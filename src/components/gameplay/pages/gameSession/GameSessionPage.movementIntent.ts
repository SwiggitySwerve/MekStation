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
 *    several modes carries all of them (Walk cyan / Run yellow / Jump red via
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
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */

import { withSameHexMovementOptions } from '@/components/gameplay/HexMapDisplay/HexCell.movementOptionSummaries';
import {
  selectAffordableBudgets,
  selectLedgerTotalMp,
  selectLedgerTotalMpForMode,
  type IBudgetProjectionContext,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  MovementType,
  type IEnvironmentalConditions,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementIntentState,
  type IMovementRangeHex,
  type IUnitGameState,
} from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
} from '@/utils/gameplay/movement/eventPath';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';
import {
  remainingMpForMode,
  routeLegMemoized,
  withSingleStepForwardLateralEnvelopeHexes,
  type IRouteAnchor,
  type IRouteLegRequest,
} from '@/utils/gameplay/movement/intentRouting';
import {
  maneuveringAceLateralShiftDirection,
  resolveSingleForwardLateralShiftSurcharge,
} from '@/utils/gameplay/movement/lateralShift';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';
import { resolveStandingPostureAccounting } from '@/utils/gameplay/movement/standaloneStandUp';

import {
  buildIntentMovementContext,
  envelopeRangeCostAgainstRemaining,
  hasStandUpPostureBeforeLocomotion,
  implicitStandingMpCostForIntent,
  intentStartsAfterStanding,
  resolveIntentBudgetInputs,
  resolveIntentCapability,
  singleStepLateralTurningPricing,
} from './GameSessionPage.movementIntent.turnRules';

// ---------------------------------------------------------------------------
// Locomotion path geometry
// ---------------------------------------------------------------------------

/**
 * The locomotion legs composed so far, or `undefined` when no locomotion item
 * exists yet. A pure read of the intent slice — the single source of truth for
 * where the path is currently anchored.
 */
export function composedLegs(
  intent: IMovementIntentState,
): readonly ILocomotionLeg[] {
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
  if (legs.length === 0) {
    return { hex: unit.position, facing: unit.facing };
  }
  return {
    hex: legs[legs.length - 1].to.hex,
    facing: facingForPathEnd(composedPath(intent, unit), unit.facing),
  };
}

/** The full composed hex path, prefixed with the unit's start hex. */
function composedPath(
  intent: IMovementIntentState,
  unit: IUnitGameState,
): readonly IHexCoordinate[] {
  return [unit.position, ...composedLegs(intent).flatMap((leg) => leg.path)];
}

/**
 * The turning MP a final facing adds past the end of the composed path,
 * priced by the shared turning and single-step forward lateral shift owners
 * with the unit's turn rules — exactly what Lock In adds for that facing. 0
 * when no locomotion path is composed.
 */
export function finalFacingTurningMpCost(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  finalFacing: Facing,
  hasJustStood = false,
): number {
  const legs = composedLegs(intent);
  if (legs.length === 0) return 0;
  if (intent.lockedMode === MovementType.Jump) return 0;
  const mode = intent.lockedMode ?? MovementType.Walk;
  const resolvedCapability = resolveIntentCapability(unit, capability);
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
    to: path[path.length - 1],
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

/** The current last waypoint hex, or `null` when the path is empty. */
export function lastWaypointHex(
  intent: IMovementIntentState,
): IHexCoordinate | null {
  const legs = composedLegs(intent);
  return legs.length === 0 ? null : legs[legs.length - 1].to.hex;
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
  // The facing arriving at the new last waypoint is the direction of travel of
  // the leg that will become last (its `to.facingChange` records the hexsides
  // turned; a single-step forward lateral leg keeps `unit.facing`).
  const priorLeg = legs[legs.length - 2];
  if (
    legs.length === 2 &&
    priorLeg.path.length === 1 &&
    priorLeg.to.facingChange === 0 &&
    maneuveringAceLateralShiftDirection({
      from: unit.position,
      to: priorLeg.to.hex,
      facing: unit.facing,
    }) !== null
  ) {
    return unit.facing;
  }
  return facingFromLegPath(priorLeg, unit.facing);
}

/**
 * The facing a unit ends a leg with — the direction of travel into the leg's
 * destination hex. Derived from the leg's routed `path`, not recomputed.
 */
function facingFromLegPath(leg: ILocomotionLeg, fallback: Facing): Facing {
  const path = leg.path;
  if (path.length === 0) return fallback;
  const to = path[path.length - 1];
  const from = path.length >= 2 ? path[path.length - 2] : leg.from.hex;
  return facingBetween(from, to, fallback);
}

/** Axial direction → `Facing` index (flat-top hex, matches the engine). */
function facingBetween(
  from: IHexCoordinate,
  to: IHexCoordinate,
  fallback: Facing,
): Facing {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  // Axial neighbour deltas ordered N, NE, SE, S, SW, NW (Facing enum order).
  const deltas: readonly (readonly [number, number])[] = [
    [0, -1],
    [1, -1],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ];
  for (let i = 0; i < deltas.length; i++) {
    if (deltas[i][0] === dq && deltas[i][1] === dr) return i as Facing;
  }
  return fallback;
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
}

/**
 * Build the merged reachable-hex set for ALL still-affordable Movement Budgets,
 * each filtered to its REMAINING MP after the composed ledger. Hexes reachable
 * under several modes are merged so `HexCell` can render every mode's palette
 * simultaneously (Walk cyan / Run yellow / Jump red). A budget whose remaining
 * MP is 0 contributes no hexes — "a budget made entirely unaffordable SHALL
 * have no envelope rendered".
 */
export function buildIntentEnvelopeHexes({
  intent,
  unit,
  capability,
  grid,
  budgetContext,
  environmentalConditions,
  optionalRules,
  hasJustStood = false,
}: IIntentEnvelopeParams): readonly IMovementRangeHex[] {
  const resolvedCapability =
    resolveIntentCapability(unit, capability) ?? capability;
  const resolved = resolveIntentBudgetInputs({
    unit,
    budgetContext: { ...budgetContext, capability: resolvedCapability },
    environmentalConditions,
    hasJustStood,
  });
  const affordable = selectAffordableBudgets(intent, resolved.budgetContext);
  if (affordable.length === 0) return [];

  const ruleOptions = {
    environmentalConditions: resolved.environmentalConditions,
    optionalRules,
    hasJustStood: resolved.hasJustStood,
  };
  const standUpAlreadyInLedger = hasStandUpPostureBeforeLocomotion(intent);
  const isFirstLeg = composedLegs(intent).length === 0;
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
    const envelope = isFirstLeg
      ? withSingleStepForwardLateralEnvelopeHexes({
          envelope: rawEnvelope,
          unit,
          mode: budget.mode,
          grid,
          capability: resolvedCapability,
          standUpMode: 'normal',
          ruleOptions,
        })
      : rawEnvelope;
    for (const rangeHex of envelope) {
      const effectiveRangeCost = envelopeRangeCostAgainstRemaining(
        rangeHex,
        standUpAlreadyInLedger,
        duplicateStandingCost,
      );
      if (!rangeHex.reachable || effectiveRangeCost > remaining) continue;
      const key = `${rangeHex.hex.q},${rangeHex.hex.r}`;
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
  const ledgerTotal = selectLedgerTotalMp(intent);

  // Hovering the anchor itself is a no-op (facing-only) — no leg to preview.
  if (hexEquals(anchor.hex, hoveredHex)) return null;

  const routed = routeCheapestLeg({
    ...params,
    anchor,
    to: hoveredHex,
  });

  if (!routed) {
    return { path: [], cumulativeMpCost: ledgerTotal, unreachable: true };
  }

  return {
    path: [anchor.hex, ...routed.leg.path],
    cumulativeMpCost:
      selectLedgerTotalMpForMode(intent, routed.mode) -
      routed.replacedFinalFacingCost +
      routed.implicitStandingCost +
      routed.leg.mpCost,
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
  readonly implicitStandingCost: number;
  readonly mode: MovementType;
  readonly finalFacing: Facing;
  readonly replacedFinalFacingCost: number;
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
}: RouteCheapestLegParams): RoutedLegMatch | null {
  const resolvedCapability =
    resolveIntentCapability(unit, capability) ?? capability;
  const resolved = resolveIntentBudgetInputs({
    unit,
    budgetContext: { ...budgetContext, capability: resolvedCapability },
    environmentalConditions,
    hasJustStood,
  });
  const modes: readonly MovementType[] = intent.lockedMode
    ? [intent.lockedMode]
    : selectAffordableBudgets(intent, resolved.budgetContext).map(
        (budget) => budget.mode,
      );
  const legs = composedLegs(intent);
  const startsMove = legs.length === 0;
  const turnRules = groundTurnRulesForUnit(unit, resolvedCapability);
  const locomotion = intent.items.find((item) => item.kind === 'locomotion');
  const existingFinalFacingCost =
    locomotion?.kind === 'locomotion' ? (locomotion.finalFacingMpCost ?? 0) : 0;

  for (const mode of modes) {
    if (
      mode === MovementType.Jump &&
      (unit.prone === true ||
        unit.hullDown === true ||
        resolved.hasJustStood === true)
    ) {
      continue;
    }
    const implicitStandingCost = implicitStandingMpCostForIntent(
      intent,
      unit,
      resolvedCapability,
      mode,
      resolved.hasJustStood,
    );
    const intentStartsAfterStand = intentStartsAfterStanding(
      intent,
      unit,
      resolvedCapability,
      mode,
      resolved.hasJustStood,
    );
    const startsAfterStanding = startsMove && intentStartsAfterStand;
    const movementContext = buildIntentMovementContext(
      mode,
      unit,
      resolvedCapability,
      {
        environmentalConditions: resolved.environmentalConditions,
        optionalRules,
      },
    );
    const forfeitedLateralDiscount =
      !startsMove && mode !== MovementType.Jump && legs.length === 1
        ? singleStepLateralTurningPricing({
            legs,
            path: composedPath(intent, unit),
            unit,
            capability: resolvedCapability,
            mode,
            startsAfterStanding: intentStartsAfterStand,
            turnRules,
            movementContext,
          }).forfeitedDiscountOnNextLeg
        : 0;
    const extraConsumedForForfeited =
      forfeitedLateralDiscount > 0
        ? Math.max(0, forfeitedLateralDiscount - existingFinalFacingCost)
        : 0;
    const request: IRouteLegRequest = {
      unitId,
      grid,
      from: anchor,
      to,
      mode,
      capability: resolvedCapability,
      currentHeat: resolved.budgetContext.currentHeat,
      consumedMp:
        selectLedgerTotalMpForMode(intent, mode) +
        implicitStandingCost +
        extraConsumedForForfeited,
      startsMove,
      movementContext,
      turnRules,
      startsAfterStanding,
      terrainRevision,
    };
    const routedLeg = routeLegMemoized(request, routeCache);
    if (routedLeg) {
      const leg =
        forfeitedLateralDiscount > 0
          ? {
              ...routedLeg,
              mpCost: routedLeg.mpCost + forfeitedLateralDiscount,
            }
          : routedLeg;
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
        implicitStandingCost,
        mode,
        finalFacing: isSingleStepLateral
          ? anchor.facing
          : facingFromLegPath(leg, anchor.facing),
        replacedFinalFacingCost:
          forfeitedLateralDiscount > 0 ? existingFinalFacingCost : 0,
      };
    }
  }
  return null;
}
