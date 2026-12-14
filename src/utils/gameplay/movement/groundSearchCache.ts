import type {
  IHexCoordinate,
  IHexGrid,
  MovementTravelMode,
} from '@/types/gameplay';
import type { Facing } from '@/types/gameplay';

import type { IMovementCostContext } from './calculations';
import type { IGroundTurnOptions, IGroundTurnRules } from './groundTurnRules';

import { coordToKey } from '../hexMath';
import { groundTurnOptionsKey } from './groundTurnRules';
import {
  createPathSearchSpace,
  floodSearchSpace,
  type IFindPathOptions,
  type IPathSearchSpace,
} from './pathfinding';
import { TurnAwareGroundSearch } from './turnAwareGroundSearch';

/**
 * The three searches a ground destination may run, in the order
 * `deriveGroundRangeHex` tries them.
 */
export type GroundSearchKind = 'budget' | 'roadBonus' | 'diagnostic';

export interface IGroundSearchBinding extends IGroundTurnOptions {
  readonly grid: IHexGrid;
  readonly origin: IHexCoordinate;
  readonly movementMode: MovementTravelMode;
  readonly pathBudget: number;
  readonly maxPathCost: number;
  readonly costContext: IMovementCostContext;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
}

export function groundSearchBounds(
  binding: IGroundSearchBinding,
  kind: GroundSearchKind,
): { readonly maxCost: number; readonly options?: IFindPathOptions } {
  switch (kind) {
    case 'budget':
      return { maxCost: binding.pathBudget };
    case 'roadBonus':
      return {
        maxCost: binding.maxPathCost,
        options: { requirePavementRoadBonusSurface: true },
      };
    case 'diagnostic':
      return { maxCost: Number.MAX_SAFE_INTEGER };
  }
}

/** A `TurnAwareGroundSearch` bounded and filtered like `kind`'s search. */
export function createTurnAwareGroundSearch(
  binding: IGroundSearchBinding,
  kind: GroundSearchKind,
  space: IPathSearchSpace,
  fromFacing: Facing,
  turnOptions?: IGroundTurnOptions,
): TurnAwareGroundSearch {
  const { maxCost, options } = groundSearchBounds(binding, kind);
  const turnRules = turnOptions?.turnRules ?? binding.turnRules;
  const startsAfterStanding =
    turnOptions?.startsAfterStanding ?? binding.startsAfterStanding;
  return new TurnAwareGroundSearch({
    space,
    fromFacing,
    maxCost,
    options,
    ...(turnRules !== undefined ? { turnRules } : {}),
    ...(startsAfterStanding === true ? { startsAfterStanding: true } : {}),
  });
}

/**
 * Shared searches for one movement mode from one origin: memoised step
 * prices, and one flood per search kind. A flood only proves that the A*
 * search for a destination it never reaches would return null, so that
 * search is skipped; every path still comes from the same A*, which keeps
 * paths and their tie-breaks identical to a lone `findPath`.
 */
export class GroundSearches {
  readonly space: IPathSearchSpace;
  private readonly floods = new Map<
    GroundSearchKind,
    ReadonlyMap<string, number>
  >();
  private readonly turnAwareSearches = new Map<string, TurnAwareGroundSearch>();

  constructor(private readonly binding: IGroundSearchBinding) {
    this.space = createPathSearchSpace(
      binding.grid,
      binding.origin,
      binding.movementMode,
      binding.costContext,
    );
  }

  /**
   * The turn-aware search for one search kind and start facing, bounded and
   * filtered like that kind's entry-only search.
   */
  turnAwareSearch(
    kind: GroundSearchKind,
    fromFacing: Facing,
    turnOptions?: IGroundTurnOptions,
  ): TurnAwareGroundSearch {
    const effectiveTurnOptions: IGroundTurnOptions = {
      turnRules: turnOptions?.turnRules ?? this.binding.turnRules,
      startsAfterStanding:
        turnOptions?.startsAfterStanding ?? this.binding.startsAfterStanding,
    };
    const key = `${kind}|${fromFacing}|${groundTurnOptionsKey(effectiveTurnOptions)}`;
    let search = this.turnAwareSearches.get(key);
    if (!search) {
      search = createTurnAwareGroundSearch(
        this.binding,
        kind,
        this.space,
        fromFacing,
        effectiveTurnOptions,
      );
      this.turnAwareSearches.set(key, search);
    }
    return search;
  }

  mayReach(kind: GroundSearchKind, hex: IHexCoordinate): boolean {
    let flood = this.floods.get(kind);
    if (!flood) {
      const { maxCost, options } = groundSearchBounds(this.binding, kind);
      flood = floodSearchSpace(this.space, maxCost, options);
      this.floods.set(kind, flood);
    }
    return flood.has(coordToKey(hex));
  }
}

/**
 * Per-projection cache: `deriveReachableHexes` creates one, and every
 * candidate destination with the same origin, mode, budgets and cost context
 * shares its `GroundSearches`. The grid must not change while it is in use.
 */
export class GroundSearchCache {
  private readonly searches = new Map<string, GroundSearches>();

  constructor(private readonly grid: IHexGrid) {}

  searchesFor(binding: IGroundSearchBinding): GroundSearches | null {
    if (binding.grid !== this.grid) return null;
    // Every IMovementCostContext field is JSON-representable today. A Set, Map
    // or function field would stringify to {} or vanish, and two different
    // contexts would then share one cache entry: key such a field explicitly.
    const key = JSON.stringify([
      binding.origin.q,
      binding.origin.r,
      binding.movementMode,
      binding.pathBudget,
      binding.maxPathCost,
      binding.costContext,
      groundTurnOptionsKey(binding),
    ]);
    let searches = this.searches.get(key);
    if (!searches) {
      searches = new GroundSearches(binding);
      this.searches.set(key, searches);
    }
    return searches;
  }
}
