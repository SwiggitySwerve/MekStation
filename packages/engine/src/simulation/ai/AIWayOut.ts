/**
 * How far every hex is from a map edge for one unit, in the movement points it
 * pays to drive there. A unit that only looked at its row would drive into the
 * first ground it cannot cross and stay there.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  MovementTravelMode,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import {
  getHexMovementCost,
  type IMovementCostContext,
} from '@/utils/gameplay/movement/calculations';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';

import type { IAIUnitState, IMove } from './types';

import { ICE_DETOUR, iceCosts, type IIceCost, thinIceFor } from './AIIce';
import { resolveBotMovementCostContext } from './BotPlayerMovementDecision';

/**
 * Movement points to the edge by hex key, and the direction of the next hex on
 * the way. A hex without a way is absent.
 */
export type WayOut = ReadonlyMap<
  string,
  { readonly cost: number; readonly direction?: number }
>;

/**
 * Works back from the goal, so one search serves every place the unit may move
 * to. Other units do not count as in the way: they will have moved on. Nor do
 * turns (`turnToWayOut`). A step dearer than the unit's best move is no way.
 * `priceOf` says what a step of so many movement points counts.
 */
function waysTo(
  grid: IHexGrid,
  isGoal: (at: IHexCoordinate) => boolean,
  capability: IMovementCapability,
  context: IMovementCostContext,
  priceOf: (step: number, to: IHexCoordinate) => number,
): WayOut {
  const mode: MovementTravelMode = movementModeForPath(
    MovementType.Walk,
    capability,
  );
  const { firstHexMaxMP } = context;
  // Infantry may always walk one hex, so each of its steps can be the first.
  const priced = { ...context, isFirstStep: firstHexMaxMP !== undefined };
  const most = Math.max(
    capability.walkMP,
    capability.runMP,
    firstHexMaxMP ?? 0,
  );
  const way = new Map<string, { cost: number; direction?: number }>();
  let changed = Array.from(grid.hexes.values(), ({ coord }) => coord).filter(
    isGoal,
  );
  for (const coord of changed) way.set(coordToKey(coord), { cost: 0 });
  while (changed.length > 0) {
    const next = new Map<string, IHexCoordinate>();
    for (const to of changed) {
      const onward = way.get(coordToKey(to))?.cost ?? 0;
      for (const [side, from] of hexNeighbors(to).entries()) {
        const key = coordToKey(from);
        if (!grid.hexes.has(key)) continue;
        // No step costs less than one point.
        const known = way.get(key)?.cost ?? Infinity;
        if (onward + priceOf(1, to) >= known) continue;
        const step = getHexMovementCost(grid, to, mode, from, priced);
        if (step > most) continue;
        const cost = onward + priceOf(step, to);
        if (cost < known) {
          way.set(key, { cost, direction: (side + 3) % 6 });
          next.set(key, from);
        }
      }
    }
    changed = Array.from(next.values());
  }
  return way;
}

const sixthsBetween = (a: number, b: number): number => {
  const turns = Math.abs(a - b) % 6;
  return Math.min(turns, 6 - turns);
};

/**
 * The turn in its own hex that brings a unit nearest to facing its way out, for
 * one whose next hex costs too much together with the turn. Undefined when no
 * turn does.
 */
export function turnToWayOut(
  { missionGoal, position, facing }: IAIUnitState,
  moves: readonly IMove[],
): IMove | undefined {
  if (!missionGoal || !('edge' in missionGoal)) return undefined;
  const direction = missionGoal.way?.get(coordToKey(position))?.direction;
  if (direction === undefined) return undefined;
  let best: IMove | undefined;
  let left = sixthsBetween(facing, direction);
  for (const move of moves) {
    const after = sixthsBetween(move.facing, direction);
    if (after < left && coordToKey(move.destination) === coordToKey(position)) {
      best = move;
      left = after;
    }
  }
  return best;
}

/** The unit with the way measured, where its mission sends it to an edge. */
export function withWayOut(
  unit: IAIUnitState,
  grid: IHexGrid,
  capability: IMovementCapability,
  context?: IMovementCostContext,
): IAIUnitState {
  const { missionGoal } = unit;
  if (!missionGoal || !('edge' in missionGoal)) return unit;
  const { edge } = missionGoal;
  const size = sizeOfGrid(grid);
  const isThin = thinIceFor(unit, grid, capability);
  const way = waysTo(
    grid,
    (at) => hasReachedEdge(at, edge, size),
    capability,
    resolveBotMovementCostContext(MovementType.Walk, capability, unit, context),
    (step, to) => (isThin?.(to) ? step + ICE_DETOUR : step),
  );
  return { ...unit, missionGoal: { ...missionGoal, way } };
}

/** What the ice on each move costs the unit; nothing without any. */
export function iceCostOf(
  unit: IAIUnitState,
  grid: IHexGrid,
  capability: IMovementCapability,
  enemies: readonly IAIUnitState[],
  context?: IMovementCostContext,
): ((move: IMove) => IIceCost) | undefined {
  const isThin = thinIceFor(unit, grid, capability);
  if (!isThin) return undefined;
  const walking = resolveBotMovementCostContext(
    MovementType.Walk,
    capability,
    unit,
    context,
  );
  return iceCosts(unit, grid, enemies, isThin, (isGoal) =>
    waysTo(grid, isGoal, capability, walking, (step, to) =>
      isThin(to) ? step + ICE_DETOUR : step,
    ),
  );
}
