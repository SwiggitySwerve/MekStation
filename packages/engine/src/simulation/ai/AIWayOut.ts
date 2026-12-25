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
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import {
  getHexMovementCost,
  type IMovementCostContext,
} from '@/utils/gameplay/movement/calculations';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';

import type { IAIUnitState, IMove } from './types';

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
 * Works back from the edge, so one search serves every place the unit may move
 * to. Other units do not count as in the way: they will have moved on. Nor do
 * turns (`turnToWayOut`). A step dearer than the unit's best move is no way.
 */
function wayOut(
  grid: IHexGrid,
  edge: 'north' | 'south',
  capability: IMovementCapability,
  context: IMovementCostContext,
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
    (coord) => hasReachedEdge(coord, edge, grid.config.radius),
  );
  for (const coord of changed) way.set(coordToKey(coord), { cost: 0 });
  while (changed.length > 0) {
    const next = new Map<string, IHexCoordinate>();
    for (const to of changed) {
      const onward = way.get(coordToKey(to))?.cost ?? 0;
      for (const [side, from] of hexNeighbors(to).entries()) {
        const key = coordToKey(from);
        if (!grid.hexes.has(key)) continue;
        const step = getHexMovementCost(grid, to, mode, from, priced);
        if (step > most) continue;
        const cost = onward + step;
        if (cost < (way.get(key)?.cost ?? Infinity)) {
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
  const way = wayOut(
    grid,
    missionGoal.edge,
    capability,
    resolveBotMovementCostContext(MovementType.Walk, capability, unit, context),
  );
  return { ...unit, missionGoal: { ...missionGoal, way } };
}
