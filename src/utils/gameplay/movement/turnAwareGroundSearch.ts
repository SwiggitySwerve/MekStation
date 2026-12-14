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

import type { IGroundTurnRules } from './groundTurnRules';
import type { IFindPathOptions, IPathSearchSpace } from './pathfinding';

import { coordToKey, hexEquals, hexNeighbors } from '../hexMath';
import { groundTurnMpCost } from './eventPath';
import { canEndMovementAt, canLeaveMovementHex } from './movementAccess';
import { classifyNeighbourEntry } from './pathfinding';

export interface ITurnAwareGroundSearchRequest {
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

interface IStateNode {
  readonly key: string;
  readonly coord: IHexCoordinate;
  readonly facing: Facing;
  readonly g: number;
  readonly parent: IStateNode | null;
  readonly endOnly: boolean;
  readonly seq: number;
}

/**
 * Every (hex, facing) state reachable from the space's start within
 * `maxCost`, by entry MP (`space.stepCost`) plus the MP to turn to each
 * step's direction (`groundTurnMpCost`). Dijkstra: prices are non-negative.
 */
export class TurnAwareGroundSearch {
  private readonly settled = new Map<string, IStateNode>();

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
    for (let facing = 0; facing < 6; facing++) {
      const node = this.settled.get(stateKey(coordToKey(end), facing));
      if (!node || node.parent === null) continue;
      const cost =
        node.g +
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
      path.unshift(node.coord);
    }
    return { path, mpCost: bestCost };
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
    const best = new Map<string, IStateNode>();
    const open: IStateNode[] = [];
    let nextSeq = 0;
    const start: IStateNode = {
      key: stateKey(coordToKey(space.start), fromFacing),
      coord: space.start,
      facing: fromFacing,
      g: 0,
      parent: null,
      endOnly: false,
      seq: nextSeq++,
    };
    best.set(start.key, start);
    open.push(start);

    while (open.length > 0) {
      const current = popCheapest(open);
      if (best.get(current.key) !== current || this.settled.has(current.key)) {
        continue;
      }
      this.settled.set(current.key, current);
      if (current.endOnly) continue;

      const fromKey = coordToKey(current.coord);
      const neighbors = hexNeighbors(current.coord);
      for (let direction = 0; direction < neighbors.length; direction++) {
        const neighbor = neighbors[direction];
        if (hexEquals(neighbor, space.start)) continue;
        const entry = classifyNeighbourEntry(
          space.grid,
          neighbor,
          space.movementType,
          options,
        );
        if (entry === 'blocked') continue;
        const isFirstStep = current.parent === null;
        const stepCost = space.stepCost(
          current.coord,
          fromKey,
          direction,
          neighbor,
          isFirstStep,
        );
        if (!Number.isFinite(stepCost)) continue;
        const turnCost =
          isFirstStep && startsAfterStanding === true
            ? 0
            : groundTurnMpCost(current.facing, direction as Facing, turnRules);
        const g = current.g + stepCost + turnCost;
        if (g > maxCost) continue;
        const key = stateKey(coordToKey(neighbor), direction);
        if (this.settled.has(key)) continue;
        const existing = best.get(key);
        if (existing && existing.g <= g) continue;
        const node: IStateNode = {
          key,
          coord: neighbor,
          facing: direction as Facing,
          g,
          parent: current,
          endOnly: entry === 'endOnly',
          seq: existing ? existing.seq : nextSeq++,
        };
        best.set(key, node);
        open.push(node);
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

function stateKey(hexKey: string, facing: number): string {
  return `${hexKey}|${facing}`;
}

/** Removes and returns the lowest (g, seq) node; open sets here stay small. */
function popCheapest(open: IStateNode[]): IStateNode {
  let index = 0;
  for (let i = 1; i < open.length; i++) {
    const node = open[i];
    const cheapest = open[index];
    if (
      node.g < cheapest.g ||
      (node.g === cheapest.g && node.seq < cheapest.seq)
    ) {
      index = i;
    }
  }
  const [node] = open.splice(index, 1);
  return node;
}
