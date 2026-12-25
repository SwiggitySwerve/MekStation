/**
 * Map-side derivation for the Movement Intent Composer (change
 * `tactical-movement-intent-composer`, phase 3 — tactical-map-interface delta).
 *
 * This module turns the composed `movementIntent` slice (phase 1) plus the
 * routing engine (phase 2) into the exact map props `useGameMovementPlanning`
 * feeds `HexMapDisplay`:
 *
 *  - 3.1 Simultaneous affordable-mode envelopes recomputed against REMAINING MP
 *    (`buildIntentEnvelopeHexes`). Every still-affordable Movement Budget's
 *    reachable envelope is projected through the SAME rule-correct
 *    `deriveReachableHexes` path the legacy single-mode envelope used
 *    (threading `environmentalConditions` + `optionalRules`), filtered to
 *    `budgetMp − ledgerMp` (the budget's own ledger total), then merged per hex so a hex reachable under
 *    several modes carries all of them (Walk cyan / Run teal / Jump red via
 *    the existing `HexCell` palette). NO UI-local MP math — every cost comes
 *    from `movement-system`.
 *
 *  - 3.2 Hover preview re-anchored at the last placed Waypoint (falls back to
 *    the unit), cumulative MP including the composed ledger
 *    (`resolveIntentHoverPreview`). Uses phase-2 `routeLegMemoized`.
 *
 *  - 3.3 Click-adds-waypoint routing (`resolveWaypointClick`): route the leg
 *    from the current anchor to the clicked hex via `routeLegMemoized`; a click
 *    on the current last waypoint is a pop signal.
 */

import {
  selectIntentWithoutSameHexTurn,
  selectLedgerTotalMp,
  selectLedgerTotalMpForMode,
  selectRouteCheckedAffordableBudgets,
  selectRouteCheckedBudgetOptions,
  type IBudgetProjectionContext,
} from '@/lib/battle-session/planning/movementIntent';
import {
  isProneTurnItem,
  turnsWhileProne,
} from '@/lib/battle-session/planning/movementIntent.composition';
import {
  isGearedDraft,
  movementLegPath,
} from '@/lib/battle-session/planning/movementIntent.composition';
import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import {
  type Facing,
  MovementType,
  type IBudgetOption,
  type IEnvironmentalConditions,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementIntentState,
  type IMovementRangeHex,
  type IUnitGameState,
} from '@/types/gameplay';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import { oppositeFacing } from '@/utils/gameplay/movement/backwardMove';
import {
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
} from '@/utils/gameplay/movement/eventPath';
import {
  facingForHexTransition,
  groundTurnMpCost,
} from '@/utils/gameplay/movement/groundTurnPricing';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';
import {
  remainingMpForMode,
  routeLegMemoized,
  withSingleStepForwardLateralEnvelopeHexes,
  type IRouteAnchor,
} from '@/utils/gameplay/movement/intentRouting';
import {
  maneuveringAceLateralShiftDirection,
  resolveSingleForwardLateralShiftSurcharge,
} from '@/utils/gameplay/movement/lateralShift';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';
import { resolveStandingPostureAccounting } from '@/utils/gameplay/movement/standaloneStandUp';
import { itemAt } from '@/utils/indexed';

import {
  buildFollowOnEnvelopeHexes,
  cumulativeIntentMpCost,
  pricedIntentLeg,
  resolveIntentModeLegContext,
  type IIntentModeLegContext,
  type IIntentModeLegInputs,
} from './movementIntentRoutes.followOn';
import {
  buildIntentMovementContext,
  envelopeRangeCostAgainstRemaining,
  hasStandUpPostureBeforeLocomotion,
  intentStartsAfterStanding,
  resolveIntentBudgetInputs,
  resolveIntentCapability,
  singleStepLateralTurningPricing,
} from './movementIntentRoutes.turnRules';

// ---------------------------------------------------------------------------
// Locomotion path geometry
// ---------------------------------------------------------------------------

/**
 * The locomotion legs composed so far, or `undefined` when no locomotion item
 * exists yet. A pure read of the intent slice — the single source of truth for
 * where the path is currently anchored.
 */
function composedLegs(intent: IMovementIntentState): readonly ILocomotionLeg[] {
  const locomotion = intent.items.find((item) => item.kind === 'locomotion');
  return locomotion && locomotion.kind === 'locomotion' ? locomotion.legs : [];
}

/**
 * The hex the next leg anchors at: the destination of the last composed leg, or
 * the unit's current hex when the path is empty. This is the "last placed
 * waypoint (or the selected unit when no waypoint is placed)" the hover preview
 * and the next click both anchor at (spec: Path Preview re-anchors at last
 * waypoint).
 *
 * The anchor facing is the direction of travel into the last waypoint, not a
 * facing picked there: Lock In prices turns from the committed path alone and
 * appending a leg resets the picked facing, so routing from a picked facing
 * would price the next leg's turn differently from Lock In.
 */
export function currentPathAnchor(
  intent: IMovementIntentState,
  unit: IUnitGameState,
): IRouteAnchor {
  const legs = composedLegs(intent);
  const lastLeg = legs[legs.length - 1];
  if (!lastLeg) {
    return { hex: unit.position, facing: unit.facing };
  }
  return {
    hex: lastLeg.to.hex,
    facing: inPlanningFrame(
      intent,
      lastLeg,
      facingForPathEnd(composedPath(intent, unit), unit.facing),
    ),
  };
}

/**
 * A leg's travel facing as the direction now being planned holds it: turned
 * round when the leg goes the other way (`draftFacing`).
 */
function inPlanningFrame(
  intent: IMovementIntentState,
  leg: ILocomotionLeg,
  facing: Facing,
): Facing {
  return Boolean(leg.backward) === Boolean(intent.backward)
    ? facing
    : oppositeFacing(facing);
}

/** The full composed hex path, prefixed with the unit's start hex. */
function composedPath(
  intent: IMovementIntentState,
  unit: IUnitGameState,
): ReturnType<typeof movementLegPath> {
  return movementLegPath(unit.position, composedLegs(intent));
}

/**
 * The turning MP a final facing adds past the end of the composed path,
 * priced by the shared turning and single-step forward lateral shift owners
 * with the unit's turn rules — exactly what Lock In adds for that facing.
 *
 * With no waypoint it prices a same-hex turn at the start hex as a ground
 * move (`sameHexTurnMpCost`), never as a free Jump turn.
 */
export function finalFacingTurningMpCost(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  finalFacing: Facing,
  hasJustStood = false,
): number {
  const legs = composedLegs(intent);
  if (legs.length === 0) {
    return sameHexTurnMpCost(
      intent,
      unit,
      capability,
      finalFacing,
      hasJustStood,
    );
  }
  if (intent.lockedMode === MovementType.Jump) return 0;
  const mode = intent.lockedMode ?? MovementType.Walk;
  const resolvedCapability = resolveIntentCapability(unit, capability);
  // Legs that mix directions already hold their turns: only the last one is new.
  if (isGearedDraft(intent)) {
    return groundTurnMpCost(
      currentPathAnchor(intent, unit).facing,
      finalFacing,
      groundTurnRulesForUnit(unit, resolvedCapability),
    );
  }
  const path = composedPath(intent, unit);
  const turnRules = groundTurnRulesForUnit(unit, resolvedCapability);
  const startsAfterStanding = intentStartsAfterStanding(
    intent,
    unit,
    resolvedCapability,
    mode,
    hasJustStood,
  );
  const movementContext = buildIntentMovementContext(
    mode,
    unit,
    resolvedCapability,
  );
  const lateralSurcharge = resolveSingleForwardLateralShiftSurcharge({
    from: path[0],
    to: itemAt(path, path.length - 1),
    fromFacing: unit.facing,
    toFacing: finalFacing,
    movementType: mode,
    path,
    movementCapability: resolvedCapability ?? undefined,
    turnRules,
    startsAfterStanding,
    movementContext,
  });
  const committedTurning =
    lateralSurcharge ??
    calculateGroundPathTurningMpCost({
      path,
      fromFacing: unit.facing,
      toFacing: finalFacing,
      startsAfterStanding,
      turnRules,
    });
  const { alreadyChargedTurning } = singleStepLateralTurningPricing({
    legs,
    path,
    unit,
    capability: resolvedCapability,
    mode,
    startsAfterStanding,
    turnRules,
    movementContext,
  });
  return Math.max(0, committedTurning - alreadyChargedTurning);
}

/**
 * The turning MP of a same-hex turn from the unit's facing to `finalFacing`:
 * the shared ground turning owner over the path `[position]`, with the unit's
 * turn rules. Turns right after standing (an explicit or implicit stand, or a
 * hull-down exit) are free (MegaMek 48fcb2f64 `GetUpStep.java:63`,
 * `TurnStep.java:78`); the stand itself is charged by the budget owner.
 */
function sameHexTurnMpCost(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  finalFacing: Facing,
  hasJustStood: boolean,
): number {
  const mode =
    intent.lockedMode === MovementType.Run
      ? MovementType.Run
      : MovementType.Walk;
  const resolvedCapability = resolveIntentCapability(unit, capability);
  return calculateGroundPathTurningMpCost({
    path: [unit.position],
    fromFacing: unit.facing,
    toFacing: finalFacing,
    startsAfterStanding: intentStartsAfterStanding(
      selectIntentWithoutSameHexTurn(intent),
      unit,
      resolvedCapability,
      mode,
      hasJustStood,
    ),
    turnRules: groundTurnRulesForUnit(unit, resolvedCapability),
  });
}

/** The current last waypoint hex, or `null` when the path is empty. */
export function lastWaypointHex(
  intent: IMovementIntentState,
): IHexCoordinate | null {
  const legs = composedLegs(intent);
  const lastLeg = legs[legs.length - 1];
  return lastLeg ? lastLeg.to.hex : null;
}

/**
 * The facing to restore when the last leg is popped: the facing arriving at the
 * new last waypoint (the leg before the popped one), or the unit's facing when
 * popping the only leg.
 */
export function restoredFacingAfterPop(
  intent: IMovementIntentState,
  unit: IUnitGameState,
): Facing {
  const legs = composedLegs(intent);
  if (legs.length <= 1) return unit.facing;
  return framedArrivalFacing(intent, legs.length - 2, unit);
}

/**
 * The facing the unit arrives at `legs[index]`'s waypoint with, as appending
 * that leg recorded it: the direction of travel into the waypoint (its
 * `to.facingChange` records the hexsides turned), except that a single-step
 * forward lateral first leg keeps `unit.facing`.
 */
function legArrivalFacing(
  legs: readonly ILocomotionLeg[],
  index: number,
  unit: IUnitGameState,
): Facing {
  const leg = itemAt(legs, index);
  if (
    index === 0 &&
    leg.path.length === 1 &&
    leg.to.facingChange === 0 &&
    maneuveringAceLateralShiftDirection({
      from: unit.position,
      to: leg.to.hex,
      facing: unit.facing,
    }) !== null
  ) {
    return unit.facing;
  }
  return facingFromLegPath(leg, unit.facing);
}

/** `legArrivalFacing` in the direction now being planned. */
function framedArrivalFacing(
  intent: IMovementIntentState,
  index: number,
  unit: IUnitGameState,
): Facing {
  const legs = composedLegs(intent);
  return inPlanningFrame(
    intent,
    itemAt(legs, index),
    legArrivalFacing(legs, index, unit),
  );
}

/**
 * The draft as the next waypoint click leaves it before adding its leg: a
 * drafted same-hex turn is replaced, and a final facing picked at the last
 * waypoint resets to the arrival facing with no turning MP
 * (`appendWaypointReducer`). Hover, the follow-on envelope, click routing and
 * the budgets they route under all plan from this view, so a turn the click
 * discards is never charged, never shortens a mode's range and never hides a
 * mode it alone puts over budget. The stored draft keeps the turn until a
 * click. Returns `intent` itself when nothing would be replaced.
 */
export function selectIntentForNextWaypoint(
  intent: IMovementIntentState,
  unit: IUnitGameState,
): IMovementIntentState {
  const unturned = selectIntentWithoutSameHexTurn(intent);
  // A destination also gets a prone unit up, replacing a drafted prone turn.
  const withoutSameHexTurn = turnsWhileProne(unturned)
    ? {
        ...unturned,
        items: unturned.items.filter((item) => !isProneTurnItem(item)),
      }
    : unturned;
  const index = withoutSameHexTurn.items.findIndex(
    (item) => item.kind === 'locomotion',
  );
  const locomotion = withoutSameHexTurn.items[index];
  if (locomotion?.kind !== 'locomotion' || locomotion.legs.length === 0) {
    return withoutSameHexTurn;
  }
  const arrivalFacing = framedArrivalFacing(
    withoutSameHexTurn,
    locomotion.legs.length - 1,
    unit,
  );
  if (
    locomotion.finalFacingMpCost === undefined &&
    locomotion.finalFacing === arrivalFacing
  ) {
    return withoutSameHexTurn;
  }
  const replaced = {
    kind: 'locomotion' as const,
    legs: locomotion.legs,
    finalFacing: arrivalFacing,
  };
  return {
    ...withoutSameHexTurn,
    items: withoutSameHexTurn.items.map((item, i) =>
      i === index ? replaced : item,
    ),
  };
}

/**
 * The facing a unit ends a leg with — the direction of travel into the leg's
 * destination hex. Derived from the leg's routed `path`, not recomputed.
 */
function facingFromLegPath(leg: ILocomotionLeg, fallback: Facing): Facing {
  const path = leg.path;
  const to = path[path.length - 1];
  if (!to) return fallback;
  const from = path[path.length - 2] ?? leg.from.hex;
  return facingForHexTransition(from, to) ?? fallback;
}

// ---------------------------------------------------------------------------
// 3.1 — Simultaneous affordable-mode envelopes (Live Intersection)
// ---------------------------------------------------------------------------

export interface IIntentEnvelopeParams {
  readonly intent: IMovementIntentState;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  readonly grid: IHexGrid;
  readonly budgetContext: IBudgetProjectionContext;
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly optionalRules: readonly string[];
  readonly hasJustStood?: boolean;
  /**
   * Affordable subset of the map's checked budget options, if available,
   * derived from `selectIntentForNextWaypoint(intent, unit)`.
   */
  readonly affordableBudgets?: readonly IBudgetOption[];
  /** Follow-on legs: the occupant id routing may re-enter (default `unit.id`). */
  readonly unitId?: string;
  /** Follow-on legs: the caller's route memo, shared with hover and click. */
  readonly routeCache?: Map<string, ILocomotionLeg | null>;
  readonly terrainRevision?: number | string;
}

export interface IIntentAffordableBudgetParams {
  readonly intent: IMovementIntentState;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  readonly grid: IHexGrid;
  readonly budgetContext: IBudgetProjectionContext;
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly optionalRules?: readonly string[];
  readonly hasJustStood?: boolean;
}

/**
 * All modes for the dock's ledger, checked once on the visible grid. The map
 * and the resolver use the affordable subset of this result.
 */
export function selectIntentBudgetOptions({
  intent,
  unit,
  capability,
  grid,
  budgetContext,
  environmentalConditions,
  optionalRules,
  hasJustStood = false,
}: IIntentAffordableBudgetParams): readonly IBudgetOption[] {
  const resolvedCapability =
    resolveIntentCapability(unit, capability) ?? capability;
  const resolved = resolveIntentBudgetInputs({
    unit,
    budgetContext: { ...budgetContext, capability: resolvedCapability },
    environmentalConditions,
    hasJustStood,
  });
  return selectRouteCheckedBudgetOptions(intent, resolved.budgetContext, {
    grid,
    optionalRules,
  });
}

/**
 * Build the merged reachable-hex set for ALL still-affordable Movement Budgets,
 * each filtered to its REMAINING MP after the composed ledger. Hexes reachable
 * under several modes are merged so `HexCell` can render every mode's palette
 * simultaneously (Walk cyan / Run teal / Jump red). A budget whose remaining
 * MP is 0 contributes no hexes — "a budget made entirely unaffordable SHALL
 * have no envelope rendered".
 *
 * Before the first waypoint the envelope is the unit's own projection. After
 * it, each mode is projected from the last waypoint exactly as a click routes
 * the next leg (`buildFollowOnEnvelopeHexes`), carrying cumulative MP.
 */
export function buildIntentEnvelopeHexes({
  intent: draft,
  unit,
  capability,
  grid,
  budgetContext,
  environmentalConditions,
  optionalRules,
  hasJustStood = false,
  affordableBudgets,
  unitId,
  routeCache,
  terrainRevision,
}: IIntentEnvelopeParams): readonly IMovementRangeHex[] {
  const intent = selectIntentForNextWaypoint(draft, unit);
  const resolvedCapability =
    resolveIntentCapability(unit, capability) ?? capability;
  const resolved = resolveIntentBudgetInputs({
    unit,
    budgetContext: { ...budgetContext, capability: resolvedCapability },
    environmentalConditions,
    hasJustStood,
  });
  const affordable =
    affordableBudgets ??
    selectRouteCheckedAffordableBudgets(intent, resolved.budgetContext, {
      grid,
      optionalRules,
    });
  if (affordable.length === 0) return [];

  if (composedLegs(intent).length > 0) {
    const { legInputs } = intentLegInputs({
      intent,
      unit,
      unitId: unitId ?? resolved.budgetContext.unitId ?? unit.id,
      capability,
      grid,
      budgetContext,
      environmentalConditions,
      optionalRules,
      hasJustStood,
      terrainRevision,
      anchor: currentPathAnchor(intent, unit),
    });
    const contexts: IIntentModeLegContext[] = [];
    for (const budget of affordable) {
      if (intent.lockedMode && budget.mode !== intent.lockedMode) continue;
      const context = resolveIntentModeLegContext(legInputs, budget.mode);
      if (context) contexts.push(context);
    }
    return buildFollowOnEnvelopeHexes({
      unit,
      contexts,
      environmentalConditions: resolved.environmentalConditions,
      routeCache: routeCache ?? new Map(),
    });
  }

  const ruleOptions = {
    environmentalConditions: resolved.environmentalConditions,
    optionalRules,
    hasJustStood: resolved.hasJustStood,
  };
  const standUpAlreadyInLedger = hasStandUpPostureBeforeLocomotion(intent);
  const byHex = new Map<string, IMovementRangeHex[]>();

  for (const budget of affordable) {
    if (budget.mode === MovementType.Jump && resolved.hasJustStood) continue;
    const remaining = remainingMpForMode(
      resolvedCapability,
      budget.mode,
      resolved.budgetContext.currentHeat,
      budget.ledgerMp,
      resolved.environmentalConditions,
    );
    if (remaining <= 0) continue;

    // `budget.ledgerMp` already includes retained/implicit standing or
    // hull-down-exit MP owned by `selectBudgetOptions`, while
    // `deriveReachableHexes` also includes that posture cost in
    // `rangeHex.mpCost`. When an explicit `STAND_UP` item is also in the
    // ledger alongside `hasJustStood`, fall back to `standingCost` so standing
    // MP is still subtracted exactly once.
    const standingCostInBudget = Math.max(
      0,
      budget.ledgerMp - selectLedgerTotalMpForMode(intent, budget.mode),
    );
    const retainedStandingFallback = standUpAlreadyInLedger
      ? resolveStandingPostureAccounting({
          unit,
          capability: resolvedCapability,
          movementType: budget.mode,
          hasJustStood: resolved.hasJustStood,
        }).standingCost
      : 0;
    const duplicateStandingCost = Math.max(
      standingCostInBudget,
      retainedStandingFallback,
    );

    const rawEnvelope = deriveReachableHexes(
      unit,
      budget.mode,
      grid,
      resolvedCapability,
      'normal',
      ruleOptions,
    );
    const envelope = withSingleStepForwardLateralEnvelopeHexes({
      envelope: rawEnvelope,
      unit,
      mode: budget.mode,
      grid,
      capability: resolvedCapability,
      standUpMode: 'normal',
      ruleOptions,
    });
    for (const rangeHex of envelope) {
      const effectiveRangeCost = envelopeRangeCostAgainstRemaining(
        rangeHex,
        standUpAlreadyInLedger,
        duplicateStandingCost,
      );
      if (!rangeHex.reachable || effectiveRangeCost > remaining) continue;
      const key = coordToKey(rangeHex.hex);
      const entries = byHex.get(key) ?? [];
      entries.push(rangeHex);
      byHex.set(key, entries);
    }
  }

  const merged: IMovementRangeHex[] = [];
  byHex.forEach((entries) => merged.push(withSameHexMovementOptions(entries)));
  return merged;
}

// ---------------------------------------------------------------------------
// 3.2 — Hover preview re-anchored at the last waypoint
// ---------------------------------------------------------------------------

export interface IIntentHoverPreview {
  /** Full path to highlight (anchor → hovered hex, inclusive of both). */
  readonly path: readonly IHexCoordinate[];
  /** Cumulative MP including the composed ledger + the previewed leg. */
  readonly cumulativeMpCost: number;
  /** `true` when the hovered hex cannot be reached under any remaining budget. */
  readonly unreachable: boolean;
}

interface IRouteIntentBaseParams {
  readonly intent: IMovementIntentState;
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly capability: IMovementCapability;
  readonly grid: IHexGrid;
  readonly budgetContext: IBudgetProjectionContext;
  readonly routeCache: Map<string, ILocomotionLeg | null>;
  readonly terrainRevision?: number | string;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  readonly hasJustStood?: boolean;
  /**
   * The still-affordable budgets whose composed route Lock In accepts, when
   * the caller already derived them for `selectIntentForNextWaypoint` of this
   * intent (the hook memoizes them once per composition so hover does not
   * re-check the route per hex).
   */
  readonly affordableBudgets?: readonly IBudgetOption[];
}

export interface IResolveHoverParams extends IRouteIntentBaseParams {
  readonly hoveredHex: IHexCoordinate | null;
}

/**
 * Resolve the hover preview for the intent-first flow: route the cheapest leg
 * from the current anchor (last waypoint, else unit) to the hovered hex under
 * the cheapest affordable mode that reaches it, and report the cumulative MP
 * (ledger + this leg). Returns `null` when there is no hovered hex; returns an
 * `unreachable` preview when no affordable mode reaches it.
 */
export function resolveIntentHoverPreview(
  params: IResolveHoverParams,
): IIntentHoverPreview | null {
  const { intent, unit, hoveredHex } = params;
  if (!hoveredHex) return null;
  const anchor = currentPathAnchor(intent, unit);
  // Under a locked mode the ledger is that mode's price (a Jump pays hex
  // distance and no turn); otherwise the ground total.
  const ledgerTotal = intent.lockedMode
    ? selectLedgerTotalMpForMode(intent, intent.lockedMode)
    : selectLedgerTotalMp(intent);

  // Hovering the anchor itself is a no-op (facing-only) — no leg to preview.
  if (hexEquals(anchor.hex, hoveredHex)) return null;

  const routed = routeCheapestLeg({
    ...params,
    intent: selectIntentForNextWaypoint(intent, unit),
    anchor,
    to: hoveredHex,
  });

  if (!routed) {
    return { path: [], cumulativeMpCost: ledgerTotal, unreachable: true };
  }

  return {
    path: [anchor.hex, ...routed.leg.path],
    cumulativeMpCost: cumulativeIntentMpCost(routed.context, routed.leg.mpCost),
    unreachable: false,
  };
}

// ---------------------------------------------------------------------------
// 3.3 — Click-adds-waypoint routing
// ---------------------------------------------------------------------------

export type IntentClickResult =
  | {
      readonly kind: 'append';
      readonly leg: ILocomotionLeg;
      readonly finalFacing: Facing;
    }
  | { readonly kind: 'pop'; readonly restoredFinalFacing: Facing }
  | { readonly kind: 'ignore' };

export interface IResolveClickParams extends IRouteIntentBaseParams {
  readonly clickedHex: IHexCoordinate;
}

/**
 * Resolve a reachable-hex click into a composer edit:
 *
 *  - clicking the current last waypoint → `pop` (spec: pop limited to last
 *    waypoint / Backspace);
 *  - clicking any other affordable hex → `append` the routed leg;
 *  - an unreachable click → `ignore` (Live Intersection blocks at the source).
 */
export function resolveWaypointClick(
  params: IResolveClickParams,
): IntentClickResult {
  const { intent, unit, clickedHex } = params;
  const last = lastWaypointHex(intent);
  if (last && hexEquals(last, clickedHex)) {
    return {
      kind: 'pop',
      restoredFinalFacing: restoredFacingAfterPop(intent, unit),
    };
  }

  const anchor = currentPathAnchor(intent, unit);
  if (hexEquals(anchor.hex, clickedHex)) return { kind: 'ignore' };

  const routed = routeCheapestLeg({
    ...params,
    intent: selectIntentForNextWaypoint(intent, unit),
    anchor,
    to: clickedHex,
  });
  if (!routed) return { kind: 'ignore' };

  return {
    kind: 'append',
    leg: routed.leg,
    finalFacing: routed.finalFacing,
  };
}

// ---------------------------------------------------------------------------
// Shared leg routing
// ---------------------------------------------------------------------------

interface RouteCheapestLegParams extends IRouteIntentBaseParams {
  readonly anchor: IRouteAnchor;
  readonly to: IHexCoordinate;
}

interface RoutedLegMatch {
  readonly leg: ILocomotionLeg;
  readonly context: IIntentModeLegContext;
  readonly mode: MovementType;
  readonly finalFacing: Facing;
}

/**
 * Route the cheapest leg from `anchor` to `to`. If the player has already
 * Locked-In a mode, route only under that mode; otherwise try each still
 * affordable mode (cheapest budget MP first) and take the first that reaches the
 * hex. Every leg is priced by phase-2 `routeLegMemoized` — no local MP math.
 */
function routeCheapestLeg({
  intent,
  unit,
  unitId,
  capability,
  grid,
  budgetContext,
  anchor,
  to,
  routeCache,
  terrainRevision,
  environmentalConditions,
  optionalRules,
  hasJustStood = false,
  affordableBudgets,
}: RouteCheapestLegParams): RoutedLegMatch | null {
  const { resolvedCapability, resolved, legInputs } = intentLegInputs({
    intent,
    unit,
    unitId,
    capability,
    grid,
    budgetContext,
    environmentalConditions,
    optionalRules,
    hasJustStood,
    terrainRevision,
    anchor,
  });
  // Only modes whose composed route Lock In accepts may extend it: a leg
  // appended under a mode the route so far cannot commit in would offer
  // budgets the engine rejects.
  const modes: readonly MovementType[] = intent.lockedMode
    ? [intent.lockedMode]
    : (
        affordableBudgets ??
        selectRouteCheckedAffordableBudgets(intent, resolved.budgetContext, {
          grid,
          optionalRules,
        })
      ).map((budget) => budget.mode);
  const startsMove = legInputs.legs.length === 0;

  for (const mode of modes) {
    const context = resolveIntentModeLegContext(
      { ...legInputs, capability: resolvedCapability },
      mode,
    );
    if (!context) continue;
    const routedLeg = routeLegMemoized({ ...context.request, to }, routeCache);
    if (routedLeg) {
      const leg = pricedIntentLeg(context, routedLeg);
      const isSingleStepLateral =
        startsMove &&
        mode !== MovementType.Jump &&
        leg.path.length === 1 &&
        leg.to.facingChange === 0 &&
        maneuveringAceLateralShiftDirection({
          from: anchor.hex,
          to: leg.to.hex,
          facing: anchor.facing,
        }) !== null;
      return {
        leg,
        context,
        mode,
        finalFacing: isSingleStepLateral
          ? anchor.facing
          : facingFromLegPath(leg, anchor.facing),
      };
    }
  }
  return null;
}

interface IIntentLegInputsParams {
  readonly intent: IMovementIntentState;
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly capability: IMovementCapability;
  readonly grid: IHexGrid;
  readonly budgetContext: IBudgetProjectionContext;
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly optionalRules?: readonly string[];
  readonly hasJustStood: boolean;
  readonly terrainRevision?: number | string;
  readonly anchor: IRouteAnchor;
}

/** Resolve the draft's routing inputs once for click, hover and envelope. */
function intentLegInputs(params: IIntentLegInputsParams): {
  readonly resolvedCapability: IMovementCapability;
  readonly resolved: ReturnType<typeof resolveIntentBudgetInputs>;
  readonly legInputs: IIntentModeLegInputs;
} {
  const { intent, unit, capability } = params;
  const resolvedCapability =
    resolveIntentCapability(unit, capability) ?? capability;
  const resolved = resolveIntentBudgetInputs({
    unit,
    budgetContext: { ...params.budgetContext, capability: resolvedCapability },
    environmentalConditions: params.environmentalConditions,
    hasJustStood: params.hasJustStood,
  });
  return {
    resolvedCapability,
    resolved,
    legInputs: {
      intent,
      unit,
      unitId: params.unitId,
      capability: resolvedCapability,
      grid: params.grid,
      currentHeat: resolved.budgetContext.currentHeat,
      environmentalConditions: resolved.environmentalConditions,
      optionalRules: params.optionalRules,
      hasJustStood: resolved.hasJustStood,
      anchor: params.anchor,
      legs: composedLegs(intent),
      composedPath: composedPath(intent, unit),
      terrainRevision: params.terrainRevision,
    },
  };
}
