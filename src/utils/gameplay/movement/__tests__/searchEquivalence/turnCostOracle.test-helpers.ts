/**
 * Test-only correction to the frozen entry-cost search. MegaMek 48fcb2f64,
 * MoveStep.java:3293,3575 and TurnStep.java:77-79 charge both entry and turns.
 * Compare routes by hex and facing (MovePathFinder.java:55). The production
 * search uses a priority queue. Here we enumerate successive MP budgets,
 * keeping complete paths, in first-discovery order for equal costs.
 */
import { AXIAL_DIRECTION_DELTAS, type IHexCoordinate } from '@/types/gameplay';
import { isInBounds, isOccupied } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import {
  calculatePathMovementCost,
  getHexMovementCost,
  movementCostContextForStep,
} from '@/utils/gameplay/movement/calculations';

import {
  findPath,
  hexHasPavementRoadBonusSurface,
  type IFindPathRequest,
} from './referencePathfinding.test-helpers';

interface IRoute {
  readonly path: readonly IHexCoordinate[];
  readonly facing: number;
  readonly cost: number;
}

function turns(from: number, to: number): number {
  const difference = Math.abs(from - to);
  return Math.min(difference, 6 - difference);
}

function turnCost(path: readonly IHexCoordinate[], facing: number): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const dir = AXIAL_DIRECTION_DELTAS.findIndex(
      ({ q, r }) =>
        path[i - 1].q + q === path[i].q && path[i - 1].r + r === path[i].r,
    );
    if (dir < 0) throw new Error('Non-adjacent reference path');
    total += turns(facing, dir);
    facing = dir;
  }
  return total;
}

function routesByBudget(request: IFindPathRequest, facing: number) {
  const {
    grid,
    start,
    context = {},
    movementType = 'walk',
    maxCost = 0,
    options,
  } = request;
  const routes = new Map<string, IRoute>();
  const best = new Map<string, IRoute>();
  routes.set('origin', { path: [start], facing, cost: 0 });
  for (let mp = 0; mp <= maxCost; mp++) {
    for (const route of routes.values()) {
      if (route.cost !== mp) continue;
      const from = route.path[route.path.length - 1];
      const key = coordToKey(from);
      if (route.path.length > 1) {
        if (!best.has(key)) best.set(key, route);
        if (isOccupied(grid, from)) continue;
      }
      for (const [dir, delta] of AXIAL_DIRECTION_DELTAS.entries()) {
        const next = { q: from.q + delta.q, r: from.r + delta.r };
        if (hexEquals(start, next) || !isInBounds(grid, next)) continue;
        if (
          options?.requirePavementRoadBonusSurface &&
          !hexHasPavementRoadBonusSurface(grid, next, movementType)
        )
          continue;
        const entry = getHexMovementCost(
          grid,
          next,
          movementType,
          from,
          movementCostContextForStep(context, route.path.length === 1),
        );
        const cost = mp + turns(route.facing, dir) + entry;
        if (!Number.isFinite(cost) || cost > maxCost) continue;
        if (!Number.isInteger(cost))
          throw new Error('Expected whole MP in the search corpus');
        const state = coordToKey(next) + '|' + dir;
        if (cost < (routes.get(state)?.cost ?? Infinity)) {
          routes.set(state, { path: [...route.path, next], facing: dir, cost });
        }
      }
    }
  }
  return best;
}

/** One origin and grid per projection. Preserve the frozen path on ties,
 * unreachable destinations and unbounded diagnostic searches. */
export function projectionSearch(facing: number) {
  const cache = new Map<string, ReturnType<typeof routesByBudget>>();
  return (request: IFindPathRequest) => {
    const original = findPath(request);
    const {
      grid,
      end,
      maxCost,
      movementType = 'walk',
      context,
      options,
    } = request;
    if (
      !original ||
      maxCost === undefined ||
      !Number.isSafeInteger(maxCost) ||
      maxCost === Number.MAX_SAFE_INTEGER
    )
      return original;
    const key = JSON.stringify([movementType, context, options, maxCost]);
    let routes = cache.get(key);
    if (!routes) {
      routes = routesByBudget(request, facing);
      cache.set(key, routes);
    }
    const candidate = routes.get(coordToKey(end));
    if (!candidate) return original;
    const cost =
      calculatePathMovementCost(grid, original, movementType, context) +
      turnCost(original, facing);
    if (candidate.cost >= cost) return original;
    return candidate.path;
  };
}
