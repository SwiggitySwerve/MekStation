/**
 * How far every hex is from a map edge for one unit, in the movement points it
 * pays to drive there. A unit that only looked at its row would drive into the
 * first ground it cannot cross and stay there.
 */
import type {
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

import type { IAIUnitState } from './types';

import { resolveBotMovementCostContext } from './BotPlayerMovementDecision';

/** Movement points to the edge by hex key; a hex without a way is absent. */
export type WayOut = ReadonlyMap<string, number>;

/**
 * Works back from the edge, so one search serves every place the unit may move
 * to. Other units do not count as in the way: they will have moved on. Nor do
 * turns.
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
  const costs = new Map<string, number>();
  let changed = Array.from(grid.hexes.values(), ({ coord }) => coord).filter(
    (coord) => hasReachedEdge(coord, edge, grid.config.radius),
  );
  for (const coord of changed) costs.set(coordToKey(coord), 0);
  while (changed.length > 0) {
    const next = new Map<string, (typeof changed)[number]>();
    for (const to of changed) {
      const onward = costs.get(coordToKey(to)) ?? 0;
      for (const from of hexNeighbors(to)) {
        const key = coordToKey(from);
        if (!grid.hexes.has(key)) continue;
        const cost = onward + getHexMovementCost(grid, to, mode, from, context);
        if (cost < (costs.get(key) ?? Infinity)) {
          costs.set(key, cost);
          next.set(key, from);
        }
      }
    }
    changed = Array.from(next.values());
  }
  return costs;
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
