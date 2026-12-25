/**
 * Cheapest ground route counting facing changes.
 *
 * `findPath` minimises hex-entry MP only, and its callers add turning MP to
 * the path it returns. That can price a detour (fewer entry MP, more turns)
 * above a straight route the unit may legally take: one level up and down
 * again across 4 hexes is 6 MP straight, but the entry-only search picks a
 * 5-hex flat detour that costs 8-9 MP with its turns.
 *
 * MegaMek searches (hex, facing) states and compares MP used, turns included
 * (pinned 48fcb2f64: `common/pathfinder/MovePathFinder.java:55`
 * `AbstractPathFinder<CoordsWithFacing, ...>`; `ShortestPathFinder.java:101`
 * with `comparators/MovePathMPCostComparator.java:46-48` comparing
 * `getMpUsed()`; each facing change costs 1 MP, `moves/TurnStep.java:77-79`).
 *
 * `findCheaperTurnAwareGroundPath` is the one owner of that comparison. A
 * caller keeps its own entry-only path, tie order and pricing, and switches
 * only when this search finds a route its own pricing proves strictly
 * cheaper, so routes that were already cheapest are unchanged.
 */
import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { FACINGS } from '@/types/gameplay';

import type { IGroundTurnRules } from './groundTurnRules';
import type {
  IFindPathOptions,
  IOpenNode,
  IPathSearchSpace,
  ISearchHex,
} from './pathfinding';

import { groundTurnMpCost } from './eventPath';
import { turnsFreeIntoOnlyHex } from './groundTurnPricing';
import { canEndMovementAt, canLeaveMovementHex } from './movementAccess';
import { OpenNodeHeap } from './pathfinding';

interface ITurnAwareGroundSearchRequest {
  readonly space: IPathSearchSpace;
  readonly fromFacing: Facing;
  /** Highest entry plus turning MP a route may cost. */
  readonly maxCost: number;
  readonly options?: IFindPathOptions;
  /** Unit-type turn rules; omitted, every hexside turned costs 1 MP. */
  readonly turnRules?: IGroundTurnRules;
  /**
   * Unit stood up (GET_UP / CAREFUL_STAND) at the start of this movement, so
   * turns before the first step are free (MegaMek 48fcb2f64
   * `GetUpStep.java:63`, `CarefulStandStep.java:67`, `TurnStep.java:78`,
   * `MoveStep.java:575`).
   */
  readonly startsAfterStanding?: boolean;
}

/** One way to stand in `hex`; `f` is the MP spent to get there. */
interface IStateNode extends IOpenNode {
  readonly hex: ISearchHex;
  readonly facing: Facing;
  readonly parent: IStateNode | null;
  readonly endOnly: boolean;
}

/**
 * Every (hex, facing) state reachable from the space's start within
 * `maxCost`, by entry MP (`space.stepCost`) plus the MP to turn to each
 * step's direction (`groundTurnMpCost`). Dijkstra: prices are non-negative.
 */
export class TurnAwareGroundSearch {
  /** The cheapest state per hex, by facing. */
  private readonly states = new Map<ISearchHex, (IStateNode | undefined)[]>();

  constructor(private readonly request: ITurnAwareGroundSearchRequest) {
    this.flood();
  }

  /**
   * The cheapest route to `end`, adding the turn to `toFacing` when given
   * (otherwise the route ends facing its last step), or null.
   */
  routeTo(
    end: IHexCoordinate,
    toFacing?: Facing,
  ): {
    readonly path: readonly IHexCoordinate[];
    readonly mpCost: number;
  } | null {
    const { grid, movementType } = this.request.space;
    if (grid.movementOccupancy && !canEndMovementAt(grid, end, movementType))
      return null;
    let best: IStateNode | null = null;
    let bestCost = Infinity;
    const states = this.states.get(this.request.space.hexAt(end));
    if (!states) return null;
    for (let facing = 0; facing < 6; facing++) {
      const node = states[facing];
      if (!node || node.parent === null) continue;
      const cost =
        node.f +
        (toFacing === undefined
          ? 0
          : groundTurnMpCost(node.facing, toFacing, this.request.turnRules));
      if (
        cost < bestCost ||
        (cost === bestCost && best && node.seq < best.seq)
      ) {
        best = node;
        bestCost = cost;
      }
    }
    if (!best || bestCost > this.request.maxCost) return null;
    const path: IHexCoordinate[] = [];
    for (let node: IStateNode | null = best; node; node = node.parent) {
      path.push(node.hex.coord);
    }
    return { path: path.reverse(), mpCost: bestCost };
  }

  private flood(): void {
    const {
      space,
      fromFacing,
      maxCost,
      options = {},
      turnRules,
      startsAfterStanding,
    } = this.request;
    if (!canLeaveMovementHex(space.grid, space.start, space.movementType))
      return;
    const open = new OpenNodeHeap<IStateNode>();
    let nextSeq = 0;
    const put = (node: IStateNode): void => {
      let states = this.states.get(node.hex);
      if (!states) this.states.set(node.hex, (states = new Array(6)));
      states[node.facing] = node;
      open.push(node);
    };
    put({
      hex: space.startHex,
      facing: fromFacing,
      f: 0,
      parent: null,
      endOnly: false,
      seq: nextSeq++,
    });

    for (let current = open.pop(); current; current = open.pop()) {
      const { hex, facing } = current;
      // A cheaper route replaced this entry.
      if (this.states.get(hex)?.[facing] !== current) continue;
      if (current.endOnly) continue;

      const isFirstStep = current.parent === null;
      const neighbours = space.neighboursOf(hex);
      for (const direction of FACINGS) {
        const neighbour = neighbours[direction];
        if (neighbour === space.startHex) continue;
        const entry = space.entryOf(neighbour, options);
        if (entry === 'blocked') continue;
        const stepCost = space.stepCost(hex, direction, isFirstStep);
        if (!Number.isFinite(stepCost)) continue;
        // Free only if the move ends in this hex.
        const intoOnlyHex =
          isFirstStep &&
          direction !== facing &&
          turnsFreeIntoOnlyHex(facing, direction, turnRules);
        const turnCost =
          (isFirstStep && startsAfterStanding === true) || intoOnlyHex
            ? 0
            : groundTurnMpCost(facing, direction, turnRules);
        const f = current.f + stepCost + turnCost;
        if (f > maxCost || space.overLandBudget(hex, direction, f)) continue;
        const existing = this.states.get(neighbour)?.[direction];
        if (existing && existing.f <= f) continue;
        put({
          hex: neighbour,
          facing: direction,
          f,
          parent: current,
          endOnly: entry === 'endOnly' || intoOnlyHex,
          seq: existing ? existing.seq : nextSeq++,
        });
      }
    }
  }
}

/**
 * A route to `end` that `price` (the caller's own pricing, turns included)
 * makes strictly cheaper than `currentCost`, or null when the caller's route
 * is already cheapest.
 */
export function findCheaperTurnAwareGroundPath(input: {
  readonly search: TurnAwareGroundSearch;
  readonly end: IHexCoordinate;
  readonly toFacing?: Facing;
  readonly currentCost: number;
  readonly price: (path: readonly IHexCoordinate[]) => number;
}): readonly IHexCoordinate[] | null {
  const route = input.search.routeTo(input.end, input.toFacing);
  if (!route || route.mpCost >= input.currentCost) return null;
  return input.price(route.path) < input.currentCost ? route.path : null;
}
