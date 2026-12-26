/**
 * Where a withdrawing unit of the computer goes and how it moves there. When
 * it withdraws is `BotPlayer.evaluateRetreat`.
 */

import type { IHexCoordinate } from '@/types/gameplay';

import { BASE_HEAT_SINKS, HEAT_THRESHOLDS } from '@/constants/heat';

import type { IAIUnitState, IBotBehavior, RetreatEdge } from './types';

/**
 * Concrete edge the unit moves toward, or `null` when retreat is
 * disabled (`retreatEdge === 'none'`).
 */
type ConcreteRetreatEdge = LockedRetreatEdge | null;

export type LockedRetreatEdge = NonNullable<IAIUnitState['retreatTargetEdge']>;

/**
 * Hexes to an edge of the board. North is its top, the way Facing.North
 * points: r = -mapRadius; west is q = -mapRadius.
 */
export function distanceToEdge(
  position: IHexCoordinate,
  edge: LockedRetreatEdge,
  mapRadius: number,
): number {
  switch (edge) {
    case 'north':
      return position.r - -mapRadius;
    case 'south':
      return mapRadius - position.r;
    case 'east':
      return mapRadius - position.q;
    case 'west':
      return position.q - -mapRadius;
  }
}

/**
 * Per task 3: pick the concrete edge to retreat toward. For explicit
 * edge names, returns that edge directly. For `'nearest'`, computes
 * the closest edge by axial distance to the unit's current hex; ties
 * resolve in the order south → east → north → west. For
 * `'none'`, returns null.
 */
export function resolveEdge(
  behavior: Pick<IBotBehavior, 'retreatEdge'>,
  position: IHexCoordinate,
  mapRadius: number,
): ConcreteRetreatEdge {
  if (behavior.retreatEdge === 'none') return null;
  if (behavior.retreatEdge !== 'nearest') {
    return behavior.retreatEdge as ConcreteRetreatEdge;
  }
  // The nearest first; edges equally far away keep this order.
  const edges: [LockedRetreatEdge, ...LockedRetreatEdge[]] = [
    'south',
    'east',
    'north',
    'west',
  ];
  edges.sort(
    (a, b) =>
      distanceToEdge(position, a, mapRadius) -
      distanceToEdge(position, b, mapRadius),
  );
  return edges[0];
}

/** What a retreating unit scores for a step toward its edge. */
export const RETREAT_STEP = 1000;

/**
 * Per task 4: scoring weight when a retreating unit evaluates a move.
 * Pure helper — caller composes with the rest of MoveAI's scoring.
 *
 * Returns 1000 × progress + facing bonus + jump penalty, where:
 * - progress = previousDistanceToEdge - newDistanceToEdge (positive
 *   when the move brings the unit closer to the retreat edge)
 * - facing bonus: +200 when `endingFacingTowardEdge` is true
 * - jump penalty: -50 when the move uses a jump movement type
 *
 * Caller must compute distance using a consistent metric (Chebyshev
 * for axial hexes is recommended per spec § 4.2).
 */
export function scoreRetreatMove(opts: {
  previousDistanceToEdge: number;
  newDistanceToEdge: number;
  endingFacingTowardEdge: boolean;
  isJumpMove: boolean;
}): number {
  const progress = opts.previousDistanceToEdge - opts.newDistanceToEdge;
  let score = progress * RETREAT_STEP;
  if (opts.endingFacingTowardEdge) score += 200;
  if (opts.isJumpMove) score -= 50;
  return score;
}

/**
 * The most heat the unit may reach before its sinks work this turn: what they
 * remove plus the heat the behavior accepts afterwards. That remainder stays
 * below the first shutdown check, whatever the behavior asks for, and is 2
 * lower while retreating. Floors at 0.
 */
export function heatBudgetBeforeSinks(
  unit: IAIUnitState,
  behavior: IBotBehavior,
): number {
  if (unit.tracksHeat === false) return Infinity;
  const accepted = Math.min(
    behavior.safeHeatThreshold,
    HEAT_THRESHOLDS.SHUTDOWN_CHECK - 1,
  );
  return Math.max(
    0,
    accepted -
      (unit.isRetreating ? 2 : 0) +
      (unit.heatDissipation ?? BASE_HEAT_SINKS),
  );
}

/**
 * Per task 5: pick the movement type for a retreating unit. Always
 * Run when available, Walk when Run is disabled (e.g., leg actuator
 * damage), never Jump.
 */
export function retreatMovementType(opts: {
  walkAvailable: boolean;
  runAvailable: boolean;
}): 'walk' | 'run' | 'stationary' {
  if (opts.runAvailable) return 'run';
  if (opts.walkAvailable) return 'walk';
  return 'stationary';
}

/**
 * Re-export for downstream consumers using string-literal edges.
 */
export type { RetreatEdge };
