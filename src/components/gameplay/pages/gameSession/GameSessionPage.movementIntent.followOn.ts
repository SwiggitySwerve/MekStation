/**
 * Leg inputs and follow-on envelopes for the Movement Intent Composer.
 *
 * `resolveIntentModeLegContext` is the one owner of how the composer routes
 * the next leg under a mode: the anchor, MP already consumed, the implicit
 * stand charge, and a forfeited single-step lateral discount. Click, hover
 * and the follow-on envelope all read it, so the map never offers a hex at
 * a cost the click would not append.
 *
 * `buildFollowOnEnvelopeHexes` projects every affordable mode from the last
 * waypoint at the arrival facing, against that mode's remaining MP: one
 * turn-aware ground search per ground mode (the same search `routeLeg`
 * uses to price turns, MegaMek 48fcb2f64 `MovePathFinder.java:55`), and
 * `routeLeg` itself for Jump, whose legs cost hex distance and clear
 * terrain with the unit's full jump MP (`MoveStep.java:3293,3382-3384`).
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { withSameHexMovementOptions } from '@/components/gameplay/HexMapDisplay/HexCell.movementOptionSummaries';
import { selectLedgerTotalMpForMode } from '@/stores/useGameplayStore.movementIntent';
import {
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
import { isInBounds } from '@/utils/gameplay/hexGrid';
import {
  coordToKey,
  hexDistance,
  hexEquals,
  hexesInRange,
} from '@/utils/gameplay/hexMath';
import { resolveMovementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';
import {
  remainingMpForMode,
  routeLegMemoized,
  type IRouteAnchor,
  type IRouteLegRequest,
} from '@/utils/gameplay/movement/intentRouting';
import {
  movementModeForPath,
  movementModeForRange,
} from '@/utils/gameplay/movement/mode';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';
import {
  canEndMovementAt,
  canLeaveMovementHex,
} from '@/utils/gameplay/movement/movementAccess';
import { createPathSearchSpace } from '@/utils/gameplay/movement/pathfinding';
import { finalStepCost } from '@/utils/gameplay/movement/rangeHexProjection';
import { TurnAwareGroundSearch } from '@/utils/gameplay/movement/turnAwareGroundSearch';

import {
  buildIntentMovementContext,
  implicitStandingMpCostForIntent,
  intentStartsAfterStanding,
  singleStepLateralTurningPricing,
} from './GameSessionPage.movementIntent.turnRules';

// ---------------------------------------------------------------------------
// Per-mode leg inputs
// ---------------------------------------------------------------------------

export interface IIntentModeLegInputs {
  readonly intent: IMovementIntentState;
  readonly unit: IUnitGameState;
  readonly unitId: string;
  /** Capability already resolved for the unit's leg profile. */
  readonly capability: IMovementCapability;
  readonly grid: IHexGrid;
  readonly currentHeat: number;
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly optionalRules?: readonly string[];
  readonly hasJustStood: boolean;
  readonly anchor: IRouteAnchor;
  /** The composed legs and the full composed hex path from the unit's hex. */
  readonly legs: readonly ILocomotionLeg[];
  readonly composedPath: readonly IHexCoordinate[];
  readonly terrainRevision?: number | string;
}

export interface IIntentModeLegContext {
  readonly mode: MovementType;
  /** Everything `routeLeg` needs except the destination. */
  readonly request: Omit<IRouteLegRequest, 'to'>;
  readonly ledgerMp: number;
  readonly implicitStandingCost: number;
  /** Turning MP a single-step lateral first leg no longer saves. */
  readonly forfeitedLateralDiscount: number;
}

/**
 * How the composer routes the next leg under `mode`, or `null` when the mode
 * cannot extend the draft (Jump while prone, hull-down or just stood).
 * `inputs.intent` is the draft as the next click leaves it
 * (`selectIntentForNextWaypoint`), so it carries no picked final-facing turn.
 */
export function resolveIntentModeLegContext(
  inputs: IIntentModeLegInputs,
  mode: MovementType,
): IIntentModeLegContext | null {
  const { intent, unit, capability, legs } = inputs;
  if (
    mode === MovementType.Jump &&
    (unit.prone === true ||
      unit.hullDown === true ||
      inputs.hasJustStood === true)
  ) {
    return null;
  }
  const startsMove = legs.length === 0;
  const turnRules = groundTurnRulesForUnit(unit, capability);
  const implicitStandingCost = implicitStandingMpCostForIntent(
    intent,
    unit,
    capability,
    mode,
    inputs.hasJustStood,
  );
  const intentStartsAfterStand = intentStartsAfterStanding(
    intent,
    unit,
    capability,
    mode,
    inputs.hasJustStood,
  );
  const movementContext = buildIntentMovementContext(mode, unit, capability, {
    environmentalConditions: inputs.environmentalConditions,
    optionalRules: inputs.optionalRules,
  });
  const forfeitedLateralDiscount =
    !startsMove && mode !== MovementType.Jump && legs.length === 1
      ? singleStepLateralTurningPricing({
          legs,
          path: inputs.composedPath,
          unit,
          capability,
          mode,
          startsAfterStanding: intentStartsAfterStand,
          turnRules,
          movementContext,
        }).forfeitedDiscountOnNextLeg
      : 0;
  const ledgerMp = selectLedgerTotalMpForMode(intent, mode);
  return {
    mode,
    request: {
      unitId: inputs.unitId,
      grid: inputs.grid,
      from: inputs.anchor,
      mode,
      capability,
      currentHeat: inputs.currentHeat,
      consumedMp: ledgerMp + implicitStandingCost + forfeitedLateralDiscount,
      startsMove,
      movementContext,
      turnRules,
      startsAfterStanding: startsMove && intentStartsAfterStand,
      terrainRevision: inputs.terrainRevision,
    },
    ledgerMp,
    implicitStandingCost,
    forfeitedLateralDiscount,
  };
}

/** The leg as the draft records it: routed cost plus any forfeited discount. */
export function pricedIntentLeg(
  context: IIntentModeLegContext,
  routedLeg: ILocomotionLeg,
): ILocomotionLeg {
  return context.forfeitedLateralDiscount > 0
    ? {
        ...routedLeg,
        mpCost: routedLeg.mpCost + context.forfeitedLateralDiscount,
      }
    : routedLeg;
}

/** Draft MP under the context's mode once `leg` (already priced) is added. */
export function cumulativeIntentMpCost(
  context: IIntentModeLegContext,
  pricedLegMpCost: number,
): number {
  return context.ledgerMp + context.implicitStandingCost + pricedLegMpCost;
}

// ---------------------------------------------------------------------------
// Follow-on envelope
// ---------------------------------------------------------------------------

export interface IFollowOnEnvelopeParams {
  readonly unit: IUnitGameState;
  readonly contexts: readonly IIntentModeLegContext[];
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly routeCache: Map<string, ILocomotionLeg | null>;
}

/**
 * Every hex a click from the last waypoint appends, per affordable mode,
 * carrying the draft's cumulative MP under that mode. The anchor itself is
 * the pop target and never offered.
 */
export function buildFollowOnEnvelopeHexes({
  unit,
  contexts,
  environmentalConditions,
  routeCache,
}: IFollowOnEnvelopeParams): readonly IMovementRangeHex[] {
  const byHex = new Map<string, IMovementRangeHex[]>();
  const add = (cell: IMovementRangeHex): void => {
    const key = coordToKey(cell.hex);
    const entries = byHex.get(key) ?? [];
    entries.push(cell);
    byHex.set(key, entries);
  };

  for (const context of contexts) {
    const { request } = context;
    const remaining = remainingMpForMode(
      request.capability,
      context.mode,
      request.currentHeat,
      request.consumedMp,
      environmentalConditions,
    );
    if (remaining <= 0) continue;
    if (
      !canLeaveMovementHex(
        request.grid,
        request.from.hex,
        context.mode,
        request.unitId,
      )
    ) {
      continue;
    }
    const cells =
      context.mode === MovementType.Jump
        ? jumpFollowOnCells(unit, context, remaining, routeCache)
        : groundFollowOnCells(unit, context, remaining, routeCache);
    cells.forEach(add);
  }

  const merged: IMovementRangeHex[] = [];
  byHex.forEach((entries) => merged.push(withSameHexMovementOptions(entries)));
  return merged;
}

function jumpFollowOnCells(
  unit: IUnitGameState,
  context: IIntentModeLegContext,
  remaining: number,
  routeCache: Map<string, ILocomotionLeg | null>,
): readonly IMovementRangeHex[] {
  const { request } = context;
  const cells: IMovementRangeHex[] = [];
  for (const hex of hexesInRange(request.from.hex, remaining)) {
    if (hexEquals(hex, request.from.hex)) continue;
    const leg = routeLegMemoized({ ...request, to: hex }, routeCache);
    if (!leg) continue;
    cells.push(
      followOnCell(
        unit,
        context,
        hex,
        leg.mpCost,
        [request.from.hex, ...leg.path],
        {
          movementMode: movementModeForRange(
            MovementType.Jump,
            request.capability,
          ),
        },
      ),
    );
  }
  return cells;
}

/**
 * One turn-aware search from the anchor prices every ground destination the
 * way `routeLeg` does for a later leg: not the move's first step, no
 * post-stand free turn, capped at the remaining MP.
 */
function groundFollowOnCells(
  unit: IUnitGameState,
  context: IIntentModeLegContext,
  remaining: number,
  routeCache: Map<string, ILocomotionLeg | null>,
): readonly IMovementRangeHex[] {
  const { request } = context;
  const { grid, from, capability, mode, unitId } = request;
  const movementMode = movementModeForPath(mode, capability);
  const costContext = {
    ...resolveMovementCostContextForCapability(
      mode,
      capability,
      request.movementContext,
    ),
    isFirstStep: false,
  };
  const search = new TurnAwareGroundSearch({
    space: createPathSearchSpace(grid, from.hex, movementMode, costContext),
    fromFacing: from.facing,
    maxCost: remaining,
    ...(request.turnRules !== undefined
      ? { turnRules: request.turnRules }
      : {}),
  });
  const cells: IMovementRangeHex[] = [];
  for (const hex of hexesInRange(from.hex, remaining)) {
    if (hexEquals(hex, from.hex) || !isInBounds(grid, hex)) continue;
    if (!canEndMovementAt(grid, hex, mode, unitId)) continue;
    const route =
      search.routeTo(hex) ?? ownStartHexRoute(unit, context, hex, routeCache);
    if (!route) continue;
    const finalStep = finalStepCost(
      grid,
      route.path,
      movementMode,
      costContext,
    );
    cells.push(
      followOnCell(unit, context, hex, route.mpCost, route.path, {
        movementMode,
        terrainCost: finalStep?.terrainCost,
        elevationDelta: finalStep?.elevationDelta,
        elevationCost: finalStep?.elevationCost,
      }),
    );
  }
  return cells;
}

/**
 * The search treats every occupant as foreign, so the unit's own start hex
 * (which `routeLeg` lets it re-enter) is routed directly.
 */
function ownStartHexRoute(
  unit: IUnitGameState,
  context: IIntentModeLegContext,
  hex: IHexCoordinate,
  routeCache: Map<string, ILocomotionLeg | null>,
): {
  readonly path: readonly IHexCoordinate[];
  readonly mpCost: number;
} | null {
  if (!hexEquals(hex, unit.position)) return null;
  const leg = routeLegMemoized({ ...context.request, to: hex }, routeCache);
  return leg
    ? { path: [context.request.from.hex, ...leg.path], mpCost: leg.mpCost }
    : null;
}

function followOnCell(
  unit: IUnitGameState,
  context: IIntentModeLegContext,
  hex: IHexCoordinate,
  routedMpCost: number,
  path: readonly IHexCoordinate[],
  extra: Pick<
    IMovementRangeHex,
    'movementMode' | 'terrainCost' | 'elevationDelta' | 'elevationCost'
  >,
): IMovementRangeHex {
  const { capability } = context.request;
  return {
    hex,
    mpCost: cumulativeIntentMpCost(
      context,
      routedMpCost + context.forfeitedLateralDiscount,
    ),
    path,
    heatGenerated: calculateMovementHeat(
      context.mode,
      hexDistance(unit.position, hex),
      {
        movementMode: capability.movementMode,
        movementHeatProfile: capability.movementHeatProfile,
        partialWingJumpBonus: capability.partialWingJumpBonus,
      },
    ),
    reachable: true,
    movementType: context.mode,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Hover info
// ---------------------------------------------------------------------------

/**
 * Legacy reasons that describe the destination itself, so they hold from any
 * anchor (`useHoverUnreachableReason` shows them on the Unreachable tooltip).
 */
const ANCHOR_INDEPENDENT_REASONS: ReadonlySet<
  NonNullable<IMovementRangeHex['movementInvalidReason']>
> = new Set(['DestinationOccupied', 'DestinationOutOfBounds', 'UnitImmobile']);

export interface IComposerHoverInfoParams {
  readonly hoveredHex: IHexCoordinate | null;
  /** The composer's hover preview reaches the hex. */
  readonly hoverReachable: boolean;
  readonly envelopeCell: IMovementRangeHex | undefined;
  /** A waypoint is placed, so the legacy projection's start is stale. */
  readonly hasWaypoint: boolean;
  /** The legacy single-mode projection from the unit's start hex. */
  readonly resolveLegacyInfo: () => IMovementRangeHex | undefined;
}

/**
 * The movement cell the hover tooltip reads while the composer owns the map.
 * The composer's own envelope cell wins. The legacy projection prices from
 * the unit's start, so once a waypoint is placed it may only supply a
 * destination reason, and it never presents a hex as reachable when the
 * composer cannot reach it.
 */
export function composerHoverMovementInfo({
  hoveredHex,
  hoverReachable,
  envelopeCell,
  hasWaypoint,
  resolveLegacyInfo,
}: IComposerHoverInfoParams): IMovementRangeHex | undefined {
  if (!hoveredHex) return undefined;
  if (hoverReachable) {
    if (envelopeCell || hasWaypoint) return envelopeCell;
    return resolveLegacyInfo();
  }
  const legacy = resolveLegacyInfo();
  if (!legacy || legacy.reachable) return undefined;
  if (!hasWaypoint) return legacy;
  return legacy.movementInvalidReason !== undefined &&
    ANCHOR_INDEPENDENT_REASONS.has(legacy.movementInvalidReason)
    ? legacy
    : undefined;
}
