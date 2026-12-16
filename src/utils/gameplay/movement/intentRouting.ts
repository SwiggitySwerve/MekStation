/**
 * Waypoint routing engine for the Movement Intent Composer (change
 * `tactical-movement-intent-composer`, design D2 / D3).
 *
 * This is the pure engine surface phase 3's map interaction sits on top of.
 * It answers three questions, each by delegating to an EXISTING
 * `movement-system` code path — there is NO UI-local movement math here:
 *
 *  - D2 (task 2.1 / 2.2): route the cheapest legal leg between two consecutive
 *    Locomotion Path anchors using entry-only A* (`findPath`) plus the
 *    authoritative turn-aware ground search (`TurnAwareGroundSearch` /
 *    `findCheaperTurnAwareGroundPath`, MegaMek `48fcb2f64`
 *    `MovePathFinder.java:55`, `ShortestPathFinder.java:101`) when turns could
 *    make an alternative ground route strictly cheaper, and price it via
 *    `calculatePathMovementCost` and `calculateGroundPathTurningMpCost`.
 *    Jump legs route point-to-point with 0 ground turn cost
 *    (`TurnStep.java:77`, `MoveStep.java:3293,3382-3384`) and enforce jump
 *    elevation/clearance legality. The route is memoized per routing inputs
 *    (unitId, mode, movement mode/context, remainingMp, terrain revision,
 *    endpoints, startsMove, turn rules) so a re-render or repeated hover does
 *    not re-run pathfinding on large maps.
 *
 *  - D3 (task 2.3): Live Intersection. After every composition edit, recompute
 *    the set of hexes still placeable as a waypoint — the union, over every
 *    still-affordable Movement Budget, of that budget's reachable envelope
 *    filtered to the budget's REMAINING MP (budget MP minus the composed
 *    ledger total). `deriveReachableHexes` computes each hex's true `mpCost`;
 *    remaining MP is applied purely as a threshold, so the reach shrinks as the
 *    ledger grows without any local cost formula.
 *
 * Every MP value returned by this module originates from `movement-system`
 * (`findPath`, `TurnAwareGroundSearch`, `calculatePathMovementCost`,
 * `calculateGroundPathTurningMpCost`, `getMaxMP`, `getHeatMovementPenalty`,
 * `deriveReachableHexes`). The composer's Live Intersection guarantee — that a
 * player cannot compose an intent no budget affords — follows by construction:
 * `placeableWaypointHexes` never returns a hex whose reach cost exceeds every
 * remaining budget, so appending it is impossible.
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */

import { getHeatMovementPenalty } from '@/constants/heat';
import {
  MovementType,
  type Facing,
  type IEnvironmentalConditions,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementRangeHex,
  type IUnitGameState,
  type StandUpMode,
} from '@/types/gameplay';

import type { UnitMovementType } from './types';

import { isInBounds } from '../hexGrid';
import { coordToKey, hexDistance, hexEquals, hexLine } from '../hexMath';
import {
  calculatePathMovementCost,
  getJumpClearanceBlockedReason,
  getJumpElevationBlockedReason,
  type IMovementCostContext,
} from './calculations';
import { resolveMovementCostContextForCapability } from './costContext';
import {
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
} from './eventPath';
import {
  groundTurnOptionsKey,
  resolveGroundTurnRules,
  type IGroundTurnRules,
} from './groundTurnRules';
import {
  tryRouteSingleStepForwardLateralLeg,
  withSingleStepForwardLateralEnvelopeHexes,
  type ISingleStepForwardLateralEnvelopeParams,
} from './intentRoutingLateral';
import { movementModeForPath } from './mode';
import { canEndMovementAt, canLeaveMovementHex } from './movementAccess';
import {
  createPathSearchSpace,
  findPath,
  type IPathSearchSpace,
} from './pathfinding';
import { deriveReachableHexes } from './reachable';
import {
  findCheaperTurnAwareGroundPath,
  TurnAwareGroundSearch,
} from './turnAwareGroundSearch';
import { getEnvironmentalMaxMP } from './validation';

export {
  withSingleStepForwardLateralEnvelopeHexes,
  type ISingleStepForwardLateralEnvelopeParams,
};

// ---------------------------------------------------------------------------
// Leg routing (D2, tasks 2.1 / 2.2)
// ---------------------------------------------------------------------------

/**
 * A single Locomotion Path anchor: the hex the leg starts from and the unit's
 * facing when it arrives there. The first leg's anchor is the unit's start hex
 * and start facing; each subsequent anchor is the previous leg's destination
 * and the previous leg's `finalFacing`.
 */
export interface IRouteAnchor {
  readonly hex: IHexCoordinate;
  readonly facing: Facing;
}

/**
 * Everything the router needs to route + price one leg. The `capability` and
 * `currentHeat` project the budget MP via `movement-system`; `mode` selects the
 * walk/run/jump cost table; `terrainRevision` participates only in the memo key
 * (bump it when the grid's terrain changes so stale routes are discarded).
 */
export interface IRouteLegRequest {
  readonly unitId: string;
  readonly grid: IHexGrid;
  readonly from: IRouteAnchor;
  readonly to: IHexCoordinate;
  readonly mode: MovementType;
  readonly capability: IMovementCapability;
  readonly currentHeat: number;
  /** MP already consumed by the composition so far (posture + prior legs). */
  readonly consumedMp: number;
  /**
   * True only for the move's first locomotion leg. A later leg's first hex is
   * not the move's first step (MegaMek `MoveStep.evaluateFirstStep`), so a Run
   * may not enter water there.
   */
  readonly startsMove: boolean;
  readonly movementContext?: IMovementCostContext;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  /** Opaque terrain-revision token; only affects memoization, never routing. */
  readonly terrainRevision?: number | string;
}

/**
 * Remaining MP for a mode after the composition-so-far is spent: the
 * damage/heat-adjusted budget minus the MP already consumed, floored at 0. Used
 * to cap the A* search (`maxCost`) so the router never returns a leg the
 * remaining budget cannot pay for. All inputs come from `movement-system`.
 */
export function remainingMpForMode(
  capability: IMovementCapability,
  mode: MovementType,
  currentHeat: number,
  consumedMp: number,
  environmentalConditions?: IEnvironmentalConditions,
): number {
  const budget = getEnvironmentalMaxMP(
    capability,
    mode,
    getHeatMovementPenalty(currentHeat),
    environmentalConditions,
  );
  return Math.max(0, budget - consumedMp);
}

/**
 * Route + price the cheapest legal leg from `from` to `to`. Returns `null` when
 * no legal path exists within the remaining budget (the click is unreachable —
 * Live Intersection would already have blocked it, so this is a defensive
 * no-op). The returned `ILocomotionLeg` carries:
 *
 *  - `path`: the hex sequence INCLUSIVE of `to`, EXCLUSIVE of `from`, exactly
 *    the shape the intent slice concatenates (`useGameplayStore.movementIntent`
 *    `intentToMovementDeclaration`).
 *  - `mpCost`: for ground modes, terrain-adjusted per-hex MP + facing-change
 *    MP via `calculatePathMovementCost` + `calculateGroundPathTurningMpCost`
 *    (choosing a strictly cheaper turn-aware route via `TurnAwareGroundSearch`
 *    when entry-only A* incurs turns); for Jump, point-to-point hex distance
 *    with 0 terrain/elevation/turning cost (MegaMek `48fcb2f64`
 *    `MoveStep.java:3293,3382-3384`, `TurnStep.java:77`).
 *  - `to.facingChange`: the hexsides turned arriving at the destination (0 for
 *    Jump legs, which never pay ground pivot MP).
 */
export function routeLeg(request: IRouteLegRequest): ILocomotionLeg | null {
  const { unitId, grid, from, to, mode, capability, currentHeat, consumedMp } =
    request;

  // Degenerate: clicking the anchor hex itself is a facing-only leg (no move).
  if (hexEquals(from.hex, to)) return null;
  if (!isInBounds(grid, to)) return null;
  if (
    !canEndMovementAt(grid, to, mode, unitId) ||
    !canLeaveMovementHex(grid, from.hex, mode, unitId)
  )
    return null;
  if (mode === MovementType.Stationary) return null;

  const remainingMp = remainingMpForMode(
    capability,
    mode,
    currentHeat,
    consumedMp,
    request.movementContext?.environmentalConditions,
  );
  if (remainingMp <= 0) return null;

  if (mode === MovementType.Jump) {
    return routeJumpLeg(request, remainingMp);
  }

  return routeGroundLeg(request, remainingMp);
}

/**
 * The MP a Jump leg costs: one per hex of straight-line distance between its
 * anchors, with no terrain, elevation or turning cost (MegaMek `48fcb2f64`
 * `MoveStep.java:3293` sets `mp = 1` and `MoveStep.java:3382-3384` returns
 * before any add while jumping; `TurnStep.java:77-79` turns free while
 * jumping). `routeLeg` prices Jump legs with it, and the intent ledger prices
 * every composed leg with it under a Jump budget.
 */
export function jumpLegMpCost(
  from: IHexCoordinate,
  to: IHexCoordinate,
): number {
  return hexDistance(from, to);
}

function routeJumpLeg(
  request: IRouteLegRequest,
  remainingMp: number,
): ILocomotionLeg | null {
  const { grid, from, to, capability, currentHeat, startsMove } = request;
  const distance = jumpLegMpCost(from.hex, to);
  if (distance <= 0 || distance > remainingMp) return null;

  const effectiveJumpMp = startsMove
    ? remainingMp
    : remainingMpForMode(
        capability,
        MovementType.Jump,
        currentHeat,
        0,
        request.movementContext?.environmentalConditions,
      );
  if (
    getJumpElevationBlockedReason(grid, from.hex, to, effectiveJumpMp) !==
      null ||
    getJumpClearanceBlockedReason(grid, from.hex, to, effectiveJumpMp) !== null
  ) {
    return null;
  }

  const legPath = hexLine(from.hex, to).slice(1);
  if (legPath.length === 0) return null;

  return {
    from: { hex: from.hex, facingChange: 0 },
    to: { hex: to, facingChange: 0 },
    path: legPath,
    mpCost: distance,
  };
}

function routeGroundLeg(
  request: IRouteLegRequest,
  remainingMp: number,
): ILocomotionLeg | null {
  const { grid, from, to, mode, capability, startsMove } = request;
  const unitMovementType = movementModeForPath(mode, capability);
  const effectiveContext = resolveLegMovementContext(request);
  const turnRules = resolveGroundTurnRules(capability, request.turnRules);
  const startsAfterStanding =
    startsMove && request.startsAfterStanding === true;

  const entryPath = findPath({
    grid,
    start: from.hex,
    end: to,
    maxCost: remainingMp,
    movementType: unitMovementType,
    context: effectiveContext,
    startsMove,
  });
  if (!entryPath || entryPath.length < 2) return null;

  const pricePath = (candidate: readonly IHexCoordinate[]): number =>
    calculatePathMovementCost(
      grid,
      candidate,
      unitMovementType,
      effectiveContext,
      { startsMove },
    ) +
    calculateGroundPathTurningMpCost({
      path: candidate,
      fromFacing: from.facing,
      toFacing: facingForPathEnd(candidate, from.facing),
      startsAfterStanding,
      turnRules,
    });

  let rawPath: readonly IHexCoordinate[] = entryPath;
  let mpCost = pricePath(entryPath);
  const entryTurningCost = calculateGroundPathTurningMpCost({
    path: entryPath,
    fromFacing: from.facing,
    toFacing: facingForPathEnd(entryPath, from.facing),
    startsAfterStanding,
    turnRules,
  });

  if (entryTurningCost > 0) {
    const search = new TurnAwareGroundSearch({
      space: createLegSearchSpace(
        grid,
        from.hex,
        unitMovementType,
        effectiveContext,
        startsMove,
      ),
      fromFacing: from.facing,
      maxCost: Math.min(remainingMp, mpCost),
      ...(turnRules !== undefined ? { turnRules } : {}),
      ...(startsAfterStanding ? { startsAfterStanding: true } : {}),
    });
    const cheaperPath = findCheaperTurnAwareGroundPath({
      search,
      end: to,
      currentCost: mpCost,
      price: pricePath,
    });
    if (cheaperPath && cheaperPath.length >= 2) {
      rawPath = cheaperPath;
      mpCost = pricePath(cheaperPath);
    }
  }

  const lateralLeg = tryRouteSingleStepForwardLateralLeg({
    grid,
    fromHex: from.hex,
    fromFacing: from.facing,
    to,
    mode,
    unitMovementType,
    capability,
    turnRules,
    startsMove,
    startsAfterStanding,
    effectiveContext,
    normalMpCost: mpCost,
    remainingMp,
  });
  if (lateralLeg) return lateralLeg;

  if (!Number.isFinite(mpCost) || mpCost > remainingMp) return null;

  const finalFacing = facingForPathEnd(rawPath, from.facing);
  const facingChange = facingChangeMagnitude(from.facing, finalFacing);
  const legPath = rawPath.slice(1);

  return {
    from: { hex: from.hex, facingChange: 0 },
    to: { hex: to, facingChange },
    path: legPath,
    mpCost,
  };
}

function resolveLegMovementContext(
  request: IRouteLegRequest,
): IMovementCostContext {
  return resolveMovementCostContextForCapability(
    request.mode,
    request.capability,
    request.movementContext,
  );
}

function createLegSearchSpace(
  grid: IHexGrid,
  start: IHexCoordinate,
  movementType: UnitMovementType,
  context: IMovementCostContext,
  startsMove: boolean,
): IPathSearchSpace {
  const baseSpace = createPathSearchSpace(grid, start, movementType, context);
  if (startsMove) return baseSpace;
  return {
    grid: baseSpace.grid,
    start: baseSpace.start,
    movementType: baseSpace.movementType,
    stepCost(from, fromKey, direction, to, _isFirstStep) {
      return baseSpace.stepCost(from, fromKey, direction, to, false);
    },
  };
}

function movementCostContextKey(context: IMovementCostContext): string {
  const env = context.environmentalConditions;
  const water = context.waterCapability;
  const lateral = context.lateralShiftUnit;
  return JSON.stringify([
    context.declaredMovementType ?? null,
    context.isFirstStep ?? null,
    context.movementTerrainProfile ?? null,
    context.pavementRoadBonusProfile ?? null,
    context.unitHeight ?? null,
    env
      ? [
          env.light,
          env.precipitation,
          env.fog,
          env.blowingSand,
          env.wind,
          env.gravity,
          env.atmosphere,
          env.temperature,
        ]
      : null,
    context.optionalRules ? [...context.optionalRules] : null,
    context.pilotAbilities ? [...context.pilotAbilities] : null,
    water
      ? [
          Boolean(water.fullyAmphibious),
          Boolean(water.limitedAmphibious),
          Boolean(water.flotationHull),
          Boolean(water.frogmanSpecialist),
        ]
      : null,
    lateral
      ? [
          lateral.unitType ?? null,
          lateral.combatStateKind ?? null,
          lateral.isQuad ?? null,
          lateral.isTripod ?? null,
          lateral.hasBadTripodLeg ?? null,
          Boolean(lateral.isQuadVeeVehicleMode),
          Boolean(lateral.isQuadVeeConverting),
        ]
      : null,
  ]);
}

/** Shortest hexside rotation magnitude between two facings (0..3). */
function facingChangeMagnitude(from: Facing, to: Facing): number {
  const diff = Math.abs(from - to);
  return Math.min(diff, 6 - diff);
}

// ---------------------------------------------------------------------------
// Memoized leg routing (D2 risk mitigation, task 2.1)
// ---------------------------------------------------------------------------

/**
 * Build the memo key for a leg route. Per design D2 the memo is keyed on
 * (unitId, mode, remainingMp, terrain revision); the leg endpoints, movement
 * mode, resolved movement cost context, jump clearance budget, `startsMove`,
 * and turn options are folded in so distinct routing contexts never collide.
 * `remainingMp` folds in `consumedMp` + heat + damage, so any budget change
 * invalidates the entry without an explicit dependency list.
 */
export function routeLegMemoKey(request: IRouteLegRequest): string {
  const effectiveContext = resolveLegMovementContext(request);
  const remainingMp = remainingMpForMode(
    request.capability,
    request.mode,
    request.currentHeat,
    request.consumedMp,
    effectiveContext.environmentalConditions,
  );
  const rev = request.terrainRevision ?? 0;
  const unitMovementType = movementModeForPath(
    request.mode,
    request.capability,
  );
  const contextKey = movementCostContextKey(effectiveContext);
  const jumpClearanceMp =
    request.mode === MovementType.Jump
      ? request.startsMove
        ? remainingMp
        : remainingMpForMode(
            request.capability,
            MovementType.Jump,
            request.currentHeat,
            0,
            effectiveContext.environmentalConditions,
          )
      : '';
  const turnKey = groundTurnOptionsKey({
    turnRules: resolveGroundTurnRules(request.capability, request.turnRules),
    startsAfterStanding:
      request.startsMove && request.startsAfterStanding === true,
  });
  const lateralCapKey = [
    request.capability.mekLegProfile ?? '',
    request.capability.standUpCapability?.standUpLegProfile ?? '',
    request.capability.unitHeightProfile?.kind ?? '',
  ].join('|');
  return [
    request.unitId,
    request.mode,
    unitMovementType,
    remainingMp,
    jumpClearanceMp,
    rev,
    request.from.hex.q,
    request.from.hex.r,
    request.from.facing,
    request.to.q,
    request.to.r,
    request.startsMove,
    turnKey,
    lateralCapKey,
    contextKey,
  ].join(':');
}

/**
 * A memoizing wrapper over `routeLeg`. The cache is caller-owned (a Map the map
 * layer keeps for the lifetime of a composition frame), so this stays a pure
 * function of its inputs and never holds module-global state that could leak
 * across units or turns. `null` results are cached too — an unreachable click
 * is a stable answer for the same key.
 */
export function routeLegMemoized(
  request: IRouteLegRequest,
  cache: Map<string, ILocomotionLeg | null>,
): ILocomotionLeg | null {
  const key = routeLegMemoKey(request);
  if (cache.has(key)) return cache.get(key) ?? null;
  const leg = routeLeg(request);
  cache.set(key, leg);
  return leg;
}

// ---------------------------------------------------------------------------
// Live Intersection (D3, task 2.3)
// ---------------------------------------------------------------------------

/** One still-affordable budget the placeable-hex set is computed against. */
export interface IAffordableBudgetProjection {
  readonly mode: MovementType;
  /** Damage/heat-adjusted budget MP for the mode (from `movement-system`). */
  readonly budgetMp: number;
}

export interface IPlaceableHexRequest {
  readonly unit: IUnitGameState;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  /** MP already consumed by the composition (posture + prior legs). */
  readonly consumedMp: number;
  /** The Movement Budgets Live Intersection still considers affordable. */
  readonly affordableBudgets: readonly IAffordableBudgetProjection[];
  readonly standUpMode?: StandUpMode;
}

/**
 * Recompute the per-mode reachable envelopes against REMAINING MP after the
 * composition-so-far. For each still-affordable budget, project its full
 * envelope with `deriveReachableHexes` (the exact envelope the map already
 * renders), then keep only hexes whose true `mpCost` fits the remaining MP
 * (`budgetMp - consumedMp`). The result maps each affordable mode to its
 * shrunken envelope; the map layer (phase 3) renders these simultaneously and
 * the palette gating derives from their union.
 *
 * A budget whose remaining MP is 0 contributes an empty envelope — "a budget
 * made entirely unaffordable SHALL have no envelope rendered" (tactical-map
 * delta, envelope-shrink scenario).
 */
export function reachableEnvelopesByMode(
  request: IPlaceableHexRequest,
): Map<MovementType, readonly IMovementRangeHex[]> {
  const { unit, grid, capability, consumedMp, affordableBudgets } = request;
  const standUpMode = request.standUpMode ?? 'normal';
  const byMode = new Map<MovementType, readonly IMovementRangeHex[]>();

  for (const budget of affordableBudgets) {
    const remaining = Math.max(0, budget.budgetMp - consumedMp);
    if (remaining <= 0) {
      byMode.set(budget.mode, []);
      continue;
    }
    const fullEnvelope = withSingleStepForwardLateralEnvelopeHexes({
      envelope: deriveReachableHexes(
        unit,
        budget.mode,
        grid,
        capability,
        standUpMode,
      ),
      unit,
      mode: budget.mode,
      grid,
      capability,
      standUpMode,
    });
    // Filter to remaining MP — `deriveReachableHexes` already computed each
    // hex's true reach cost, so this is a threshold, not a cost recomputation.
    const shrunken = fullEnvelope.filter(
      (h) => h.reachable && h.mpCost <= remaining,
    );
    byMode.set(budget.mode, shrunken);
  }

  return byMode;
}

/**
 * The flat set of hexes placeable as the next Waypoint: the union of every
 * affordable budget's remaining-MP envelope, keyed by coordinate. This is the
 * Live Intersection placeable-hex set — a hex absent from it can never be
 * appended, so composing an unaffordable intent is impossible by construction.
 */
export function placeableWaypointHexes(
  request: IPlaceableHexRequest,
): ReadonlySet<string> {
  const byMode = reachableEnvelopesByMode(request);
  const placeable = new Set<string>();
  for (const envelope of Array.from(byMode.values())) {
    for (const hex of envelope) {
      placeable.add(coordToKey(hex.hex));
    }
  }
  return placeable;
}

/**
 * Whether a candidate hex is a legal next Waypoint under the current remaining
 * budgets. The composer calls this before appending — a `false` result blocks
 * the click at the source (Live Intersection).
 */
export function isPlaceableWaypoint(
  request: IPlaceableHexRequest,
  candidate: IHexCoordinate,
): boolean {
  return placeableWaypointHexes(request).has(coordToKey(candidate));
}
