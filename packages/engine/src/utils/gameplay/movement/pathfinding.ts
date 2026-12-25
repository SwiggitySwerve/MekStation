/**
 * Pathfinding Algorithms
 */

import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  PerFacing,
  MovementTravelMode,
} from '@/types/gameplay';

import { FACINGS } from '@/types/gameplay';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { isInBounds, isOccupied } from '../hexGrid';
import { hexDistance, hexEquals, hexNeighbors, coordToKey } from '../hexMath';
import { waterDepthAtPosition } from '../waterDepth';
import {
  effectiveStepIsFirst,
  getHexMovementCost,
  type IMovementCostContext,
  movementCostContextForStep,
} from './calculations';
import {
  canEndMovementAt,
  canLeaveMovementHex,
  canPassMovementHex,
} from './movementAccess';
import { isPavementRoadBonusSurfaceFeature } from './terrainRules';

export interface IFindPathOptions {
  readonly requirePavementRoadBonusSurface?: boolean;
}

export interface IFindPathRequest {
  readonly grid: IHexGrid;
  readonly start: IHexCoordinate;
  readonly end: IHexCoordinate;
  readonly maxCost?: number;
  readonly movementType?: MovementTravelMode;
  readonly context?: IMovementCostContext;
  readonly options?: IFindPathOptions;
  /** As `calculatePathMovementCost`'s `startsMove`; defaults to true. */
  readonly startsMove?: boolean;
}

type FindPathArgs =
  | readonly [request: IFindPathRequest]
  | readonly [
      grid: IHexGrid,
      start: IHexCoordinate,
      end: IHexCoordinate,
      maxCost?: number,
      movementType?: MovementTravelMode,
      context?: IMovementCostContext,
      options?: IFindPathOptions,
    ];

/** A price for each direction; NaN until a search asks for it. */
type StepCosts = [number, number, number, number, number, number];

/**
 * One hex of a search space. A space holds one object per hex, so searches
 * compare hexes by identity and read neighbours without building keys.
 */
class SearchHex {
  /** By direction; filled when a search first expands this hex. */
  neighbours: PerFacing<SearchHex> | null = null;
  /** Entry prices by direction, for the move's first step and for later ones. */
  firstStepCosts: StepCosts | null = null;
  laterStepCosts: StepCosts | null = null;
  /** `classifyNeighbourEntry` without and with the road-surface option. */
  entry: NeighbourEntry | null = null;
  roadEntry: NeighbourEntry | null = null;

  // The A* that last touched this hex, and what it knows about it.
  search = 0;
  closed = false;
  g = 0;
  h = 0;
  seq = 0;
  parent: SearchHex | null = null;

  constructor(
    readonly coord: IHexCoordinate,
    readonly key: string,
  ) {}
}

/**
 * Hexes, entry rules and step prices for searches from one start hex. Each is
 * worked out once and reused by every later search in the space, so the grid,
 * start, movement type and context must not change while it is in use.
 */
class PathSearchSpace {
  readonly startHex: SearchHex;
  /** `IMovementCostContext.landBudget`, or no limit. */
  private readonly landBudget: number;
  /** How many A* searches ran here; `SearchHex.search` names one of them. */
  searches = 0;
  private readonly hexes = new Map<string, SearchHex>();

  constructor(
    readonly grid: IHexGrid,
    readonly start: IHexCoordinate,
    readonly movementType: MovementTravelMode,
    private readonly context: IMovementCostContext,
    private readonly startsMove: boolean,
  ) {
    this.startHex = this.hexAt(start);
    this.landBudget = context.landBudget ?? Infinity;
  }

  /** Whether a step to or from land takes a swimmer to more than its land MP. */
  overLandBudget(hex: SearchHex, direction: Facing, spent: number): boolean {
    return (
      spent > this.landBudget &&
      [hex, this.neighboursOf(hex)[direction]].some(
        ({ coord }) => waterDepthAtPosition(this.grid, coord) === 0,
      )
    );
  }

  /** The space's hex at `coord`, on the grid or not. */
  hexAt(coord: IHexCoordinate): SearchHex {
    const key = coordToKey(coord);
    let hex = this.hexes.get(key);
    if (!hex) {
      hex = new SearchHex(coord, key);
      this.hexes.set(key, hex);
    }
    return hex;
  }

  /** The six neighbours of `hex`, by direction. */
  neighboursOf(hex: SearchHex): PerFacing<SearchHex> {
    if (hex.neighbours) return hex.neighbours;
    const [n, ne, se, s, sw, nw] = hexNeighbors(hex.coord);
    return (hex.neighbours = [
      this.hexAt(n),
      this.hexAt(ne),
      this.hexAt(se),
      this.hexAt(s),
      this.hexAt(sw),
      this.hexAt(nw),
    ]);
  }

  /** `classifyNeighbourEntry` for `hex`. */
  entryOf(hex: SearchHex, options: IFindPathOptions): NeighbourEntry {
    if (options.requirePavementRoadBonusSurface) {
      return (hex.roadEntry ??= this.classify(hex, options));
    }
    return (hex.entry ??= this.classify(hex, options));
  }

  /** `getHexMovementCost` for the step from `hex` in `direction`; never NaN. */
  stepCost(hex: SearchHex, direction: Facing, isFirstStep: boolean): number {
    const first = effectiveStepIsFirst(
      this.context,
      this.startsMove && isFirstStep,
    );
    const costs: StepCosts = first
      ? (hex.firstStepCosts ??= [NaN, NaN, NaN, NaN, NaN, NaN])
      : (hex.laterStepCosts ??= [NaN, NaN, NaN, NaN, NaN, NaN]);
    let cost = costs[direction];
    if (Number.isNaN(cost)) {
      cost = getHexMovementCost(
        this.grid,
        this.neighboursOf(hex)[direction].coord,
        this.movementType,
        hex.coord,
        movementCostContextForStep(this.context, first),
      );
      // A NaN price becomes Infinity: both fail the finiteness guard, and
      // every call, first or memoised, returns the same stored value.
      if (Number.isNaN(cost)) cost = Infinity;
      costs[direction] = cost;
    }
    return cost;
  }

  private classify(hex: SearchHex, options: IFindPathOptions): NeighbourEntry {
    return classifyNeighbourEntry(
      this.grid,
      hex.coord,
      this.movementType,
      options,
    );
  }
}

export type { PathSearchSpace as IPathSearchSpace, SearchHex as ISearchHex };

/** `startsMove` is `calculatePathMovementCost`'s: false continues a move. */
export function createPathSearchSpace(
  grid: IHexGrid,
  start: IHexCoordinate,
  movementType: MovementTravelMode,
  context: IMovementCostContext,
  startsMove = true,
): PathSearchSpace {
  return new PathSearchSpace(grid, start, movementType, context, startsMove);
}

/**
 * Find the shortest path between two hexes using A*.
 * Returns the path or null if no path exists.
 */
export function findPath(
  ...args: FindPathArgs
): readonly IHexCoordinate[] | null {
  const {
    grid,
    start,
    end,
    maxCost = Infinity,
    movementType = 'walk',
    context = {},
    options = {},
    startsMove = true,
  } = normalizeFindPathRequest(args);

  return findPathInSearchSpace(
    createPathSearchSpace(grid, start, movementType, context, startsMove),
    end,
    maxCost,
    options,
  );
}

/** A heap entry: `seq` is the order in which its hex first entered the open set. */
export interface IOpenNode {
  readonly f: number;
  readonly seq: number;
}

interface IOpenHex extends IOpenNode {
  readonly hex: SearchHex;
}

interface IFloodNode extends IOpenNode {
  readonly hex: SearchHex;
  /** The hex may only end a path (`classifyNeighbourEntry`), so it is not expanded. */
  readonly endOnly: boolean;
}

/**
 * How a search may enter a neighbour hex:
 * - `blocked`: never;
 * - `endOnly`: only as the end of a path
 * - `passOnly`: may be crossed but cannot be the destination
 * - `open`: as the end or a hex passed through.
 *
 * The one owner of the neighbour-entry rule (AGENTS.md invariant 1). Both
 * `findPathInSearchSpace` and `floodSearchSpace` use it, with `enteredCost`
 * for the price and the bound, so a rule change moves the A* and the overlay's
 * flood together. A new `IFindPathOptions` key is handled here.
 */
type NeighbourEntry = 'blocked' | 'endOnly' | 'passOnly' | 'open';

export function classifyNeighbourEntry(
  grid: IHexGrid,
  neighbor: IHexCoordinate,
  movementType: MovementTravelMode,
  options: IFindPathOptions,
): NeighbourEntry {
  if (!isInBounds(grid, neighbor)) return 'blocked';
  if (
    options.requirePavementRoadBonusSurface &&
    !hexHasPavementRoadBonusSurface(grid, neighbor, movementType)
  ) {
    return 'blocked';
  }
  if (!grid.movementOccupancy)
    return isOccupied(grid, neighbor) ? 'endOnly' : 'open';
  const end = canEndMovementAt(grid, neighbor, movementType);
  const pass = canPassMovementHex(grid, neighbor, movementType);
  return pass ? (end ? 'open' : 'passOnly') : end ? 'endOnly' : 'blocked';
}

/**
 * Cost `g` plus the step from `from` in `direction`, or NaN when the step has
 * no finite price or the total exceeds `maxCost`.
 */
function enteredCost(
  space: PathSearchSpace,
  from: SearchHex,
  g: number,
  direction: Facing,
  maxCost: number,
): number {
  // Only the start has no predecessor, and no search enters it again.
  const moveCost = space.stepCost(from, direction, from === space.startHex);
  if (!Number.isFinite(moveCost)) return NaN;
  const tentativeG = g + moveCost;
  if (tentativeG > maxCost) return NaN;
  return space.overLandBudget(from, direction, tentativeG) ? NaN : tentativeG;
}

/** The path of `findRouteInSearchSpace`, or null if no path exists. */
export function findPathInSearchSpace(
  space: PathSearchSpace,
  end: IHexCoordinate,
  maxCost: number = Infinity,
  options: IFindPathOptions = {},
): readonly IHexCoordinate[] | null {
  return findRouteInSearchSpace(space, end, maxCost, options)?.path ?? null;
}

/**
 * A* over a search space: the path and the sum of its step prices. The open
 * set is a binary heap ordered by (f, seq): `seq` is the order in which a hex
 * first entered the open set and survives a decrease-key. That is the
 * tie-break of the previous linear scan, which took the first lowest-f entry
 * in Map insertion order (re-setting an existing Map key keeps its position).
 * Stale heap entries are skipped.
 */
export function findRouteInSearchSpace(
  space: PathSearchSpace,
  end: IHexCoordinate,
  maxCost: number = Infinity,
  options: IFindPathOptions = {},
): { readonly path: readonly IHexCoordinate[]; readonly cost: number } | null {
  const { grid, start, movementType } = space;
  if (hexEquals(start, end)) return { path: [start], cost: 0 };

  if (!canLeaveMovementHex(grid, start, movementType)) return null;
  if (grid.movementOccupancy && !canEndMovementAt(grid, end, movementType))
    return null;
  const search = ++space.searches;
  const endHex = space.hexAt(end);
  const heap = new OpenNodeHeap<IOpenHex>();
  let nextSeq = 0;
  const open = (hex: SearchHex, g: number, parent: SearchHex | null): void => {
    if (hex.search !== search) {
      hex.search = search;
      hex.closed = false;
      hex.h = hexDistance(hex.coord, end);
      hex.seq = nextSeq++;
    }
    hex.g = g;
    hex.parent = parent;
    heap.push({ hex, f: g + hex.h, seq: hex.seq });
  };
  open(space.startHex, 0, null);

  for (let node = heap.pop(); node; node = heap.pop()) {
    const { hex: current, f } = node;
    if (current.closed) continue;
    // The linear scan only selected an entry with f < Infinity.
    if (!(f < Infinity)) break;
    current.closed = true;

    if (current === endHex) {
      const path: IHexCoordinate[] = [];
      for (let hex: SearchHex | null = current; hex; hex = hex.parent) {
        path.push(hex.coord);
      }
      return { path: path.reverse(), cost: current.g };
    }

    const neighbours = space.neighboursOf(current);
    for (const direction of FACINGS) {
      const neighbour = neighbours[direction];
      const seen = neighbour.search === search;
      if (seen && neighbour.closed) continue;

      const entry = space.entryOf(neighbour, options);
      if (entry === 'blocked') continue;
      if (entry === 'endOnly' && neighbour !== endHex) continue;

      const g = enteredCost(space, current, current.g, direction, maxCost);
      if (Number.isNaN(g)) continue;
      if (!seen || g < neighbour.g) open(neighbour, g, current);
    }
  }

  return null;
}

/**
 * Cheapest cost from the space's start to every hex it can enter for at most
 * `maxCost`, under the entry rule `findPathInSearchSpace` uses
 * (`classifyNeighbourEntry` and `enteredCost`). An `endOnly` hex can end any
 * search, so it gets a cost but is never expanded (the start always is).
 * Step prices are at least 1, so this is plain Dijkstra.
 */
export function floodSearchSpace(
  space: PathSearchSpace,
  maxCost: number,
  options: IFindPathOptions = {},
): ReadonlyMap<string, number> {
  const { grid, start, startHex, movementType } = space;
  const settled = new Map<string, number>();
  if (!canLeaveMovementHex(grid, start, movementType))
    return settled.set(startHex.key, 0);

  const best = new Map<SearchHex, IFloodNode>();
  const transitOnly = new Set<string>();
  const heap = new OpenNodeHeap<IFloodNode>();
  const startNode = { hex: startHex, f: 0, seq: 0, endOnly: false };
  let nextSeq = 1;
  best.set(startHex, startNode);
  heap.push(startNode);

  for (let current = heap.pop(); current; current = heap.pop()) {
    const { hex, f: g } = current;
    if (best.get(hex) !== current) continue;
    settled.set(hex.key, g);
    if (current.endOnly) continue;

    const neighbours = space.neighboursOf(hex);
    for (const direction of FACINGS) {
      const neighbour = neighbours[direction];
      const existing = best.get(neighbour);
      // No later route can beat a cost this low, so skip pricing the step.
      if (existing && existing.f <= g) continue;
      const entry = space.entryOf(neighbour, options);
      if (entry === 'blocked') continue;
      if (entry === 'passOnly') transitOnly.add(neighbour.key);
      const tentativeG = enteredCost(space, hex, g, direction, maxCost);
      if (Number.isNaN(tentativeG)) continue;
      if (!existing || tentativeG < existing.f) {
        const node: IFloodNode = {
          hex: neighbour,
          f: tentativeG,
          seq: existing ? existing.seq : nextSeq++,
          endOnly: entry === 'endOnly',
        };
        best.set(neighbour, node);
        heap.push(node);
      }
    }
  }

  // Transit nodes are needed during the sweep, but cannot be offered as stops.
  for (const key of transitOnly) settled.delete(key);
  return settled;
}

/** Binary min-heap of open nodes ordered by (f, seq). */
export class OpenNodeHeap<T extends IOpenNode> {
  private readonly items: T[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: T): void {
    const items = this.items;
    let index = items.length;
    items.push(node);
    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      const parent = items[parentIndex];
      // Below the root there is always a parent.
      if (!parent || !precedes(node, parent)) break;
      items[index] = parent;
      index = parentIndex;
    }
    items[index] = node;
  }

  /** Removes and returns the first node; undefined when the heap is empty. */
  pop(): T | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (last && items.length > 0) {
      let index = 0;
      for (;;) {
        let child = 2 * index + 1;
        let least = items[child];
        if (!least) break;
        const other = items[child + 1];
        if (other && precedes(other, least)) {
          child += 1;
          least = other;
        }
        if (!precedes(least, last)) break;
        items[index] = least;
        index = child;
      }
      items[index] = last;
    }
    return top;
  }
}

function precedes(a: IOpenNode, b: IOpenNode): boolean {
  return a.f < b.f || (a.f === b.f && a.seq < b.seq);
}

function normalizeFindPathRequest(args: FindPathArgs): IFindPathRequest {
  if (args.length === 1) return args[0];
  const [grid, start, end, maxCost, movementType, context, options] = args;
  return { grid, start, end, maxCost, movementType, context, options };
}

/** Every hex `path` enters, so not its first, has a surface for the road bonus. */
export function entersOnlyPavementOrRoad(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementMode: MovementTravelMode,
): boolean {
  return path
    .slice(1)
    .every((hex) => hexHasPavementRoadBonusSurface(grid, hex, movementMode));
}

export function hexHasPavementRoadBonusSurface(
  grid: IHexGrid,
  coord: IHexCoordinate,
  movementType: MovementTravelMode,
): boolean {
  const hex = grid.hexes.get(coordToKey(coord));
  if (!hex) return false;
  return terrainFeaturesFromString(hex.terrain).some((feature) =>
    isPavementRoadBonusSurfaceFeature(feature, movementType),
  );
}
