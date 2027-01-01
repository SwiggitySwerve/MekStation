/**
 * How each way of moving gets across a finished map: where it may start, what
 * each step costs and how many ways share no hex. The engine's movement and
 * start rules price and judge every step and start hex.
 */
import type { GroundMove, IStartRows } from '@/types/battlefield/Battlefield';
import type { IGameUnit, IHexGrid } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';
import type { MissionSide } from '@/types/scenario/BattleMission';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { GROUND_MOVES } from '@/types/battlefield/Battlefield';
import { Facing, GameSide } from '@/types/gameplay';
import { type IHexTerrain } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { rowWithin } from '@/utils/gameplay/deployRows';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { maximumBuildingHeight } from '@/utils/gameplay/lineOfSight.terrain';
import { getMovementStepCostBreakdown } from '@/utils/gameplay/movement/calculations';
import { strainsIce } from '@/utils/gameplay/movement/iceStep';
import { OpenNodeHeap } from '@/utils/gameplay/movement/pathfinding';
import { waterDepthFromFeatures } from '@/utils/gameplay/movement/terrainFeatureQueries';
import { createGridWithTerrain } from '@/utils/gameplay/sessionTerrain';
import { startNeeds } from '@/utils/gameplay/startHexes';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { isHeldAboveWater } from '@/utils/gameplay/waterDepth';

import { type IBattlefieldBoard, boardOf, coordOf } from './board';

/** One value for each side. The north side has the rows below 0. */
export interface ISides<T> {
  readonly north: T;
  readonly south: T;
}

/** The start row of each side, as a value of `r`. */
export type StartRows = IStartRows;

/** The rows the sides start on unless a battle says otherwise. */
export const usualRows = (size: IBoardSize): StartRows => boardOf(size).rows;

/** The start row of a side: the player starts in the south. */
export const rowOfSide = (rows: StartRows, side: MissionSide): number =>
  rows[side === 'player' ? 'south' : 'north'];

/**
 * The start rows of a battle that records a deploy row (hidden forces, a
 * convoy), which the sides stand on either side of the middle; the usual rows
 * without one.
 */
export function startRowsOf(size: IBoardSize, deployRow?: number): StartRows {
  if (deployRow === undefined) return usualRows(size);
  const row = rowWithin(deployRow, size.radius);
  return { north: 0 - row, south: row };
}

/**
 * Six costs for each hex, in the order of `board.beside`: the movement points of
 * the step to that neighbour, 0 where the step is barred.
 */
export type StepCosts = Float64Array;

/** What one way of moving finds on a map. */
export interface IMoveGround {
  readonly steps: StepCosts;
  /** The hexes of each start row where it may start. */
  readonly starts: ISides<readonly number[]>;
  /**
   * How many it may start in, on the row and up to two rows behind it. It may
   * start where the engine allows, the hex is not closed to it and a way leads
   * from it to the other side's start row.
   */
  readonly room: ISides<number>;
}

/** A map as its hexes are walked over, by hex index of the board. */
export interface ICrossingGround {
  readonly board: IBattlefieldBoard;
  readonly grid: IHexGrid;
  readonly features: readonly (readonly ITerrainFeature[])[];
  readonly elevation: readonly number[];
  /** The start row of each side that the map was read with. */
  readonly rows: StartRows;
  /** All hexes of each start row and up to two rows behind it. */
  readonly startArea: ISides<number>;
  readonly moves: Readonly<Record<GroundMove, IMoveGround>>;
}

/**
 * A hex no route of this way of moving goes into: a building; for walkers water
 * too deep to wade that nothing holds them above; for tracks and wheels ice they
 * would strain, since a vehicle that breaks it is lost. Hovercraft stay afloat.
 */
export function isClosed(
  features: readonly ITerrainFeature[],
  move: GroundMove,
): boolean {
  if (maximumBuildingHeight(features) > 0) return true;
  if (move === 'walk')
    return (
      (waterDepthFromFeatures(features) ?? 0) > 1 && !isHeldAboveWater(features)
    );
  return move !== 'hover' && strainsIce('forward', features, undefined, move);
}

/** A unit that stands for all that move this way. */
const probeOf = (move: GroundMove): IGameUnit => ({
  id: move,
  name: move,
  side: GameSide.Player,
  unitRef: move,
  pilotRef: move,
  gunnery: 4,
  piloting: 5,
  ...(move === 'walk'
    ? { unitType: UnitType.BATTLEMECH }
    : { unitType: UnitType.VEHICLE, motionType: move }),
});

/** The price of the step from a hex in direction `k`, 0 where it is barred. */
export type StepPrice = (i: number, k: number) => number;

const stepPrice =
  (
    board: IBattlefieldBoard,
    grid: IHexGrid,
    features: ICrossingGround['features'],
    move: GroundMove,
  ): StepPrice =>
  (i, k) => {
    const next = board.beside[i * 6 + k]!;
    if (next < 0 || isClosed(features[next]!, move)) return 0;
    const step = getMovementStepCostBreakdown(
      grid,
      coordOf(board, next),
      move,
      coordOf(board, i),
    );
    return step.blockedReason ? 0 : step.mpCost;
  };

function stepCosts(
  board: IBattlefieldBoard,
  grid: IHexGrid,
  features: ICrossingGround['features'],
  move: GroundMove,
): StepCosts {
  const price = stepPrice(board, grid, features, move);
  const costs = new Float64Array(board.count * 6);
  for (let i = 0; i < board.count; i++)
    for (let k = 0; k < 6; k++) costs[i * 6 + k] = price(i, k);
  return costs;
}

/** A map as the engine's grid, with its tiles and features by board index. */
function readMap(hexes: readonly IHexTerrain[], size: IBoardSize) {
  const board = boardOf(size);
  const grid = createGridWithTerrain(size, hexes);
  const tiles = Array.from(
    { length: board.count },
    (_, i) => grid.hexes.get(coordToKey(coordOf(board, i)))!,
  );
  const features = tiles.map((tile) => terrainFeaturesFromString(tile.terrain));
  return { board, grid, tiles, features };
}

/** The steps of one way of moving on a map. */
export function stepsOn(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
  move: GroundMove,
): StepCosts {
  const { board, grid, features } = readMap(hexes, size);
  return stepCosts(board, grid, features, move);
}

/**
 * The same prices for who asks about a part of a map only: each step is priced
 * when it is first asked for.
 */
export function stepPrices(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
): (move: GroundMove) => StepPrice {
  const { board, grid, features } = readMap(hexes, size);
  return (move) => {
    const price = stepPrice(board, grid, features, move);
    const known = new Float64Array(board.count * 6).fill(-1);
    return (i, k) => {
      const at = i * 6 + k;
      if (known[at]! < 0) known[at] = price(i, k);
      return known[at]!;
    };
  };
}

/** Reads a map and, for each way of moving, its steps and start hexes. */
export function crossingGround(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
  rows: StartRows = usualRows(size),
): ICrossingGround {
  const { board, grid, tiles, features } = readMap(hexes, size);
  // Only says that the unit stands on the ground, so one state serves every move.
  const state = createInitialUnitState(
    probeOf('walk'),
    { q: 0, r: 0 },
    Facing.North,
  );

  /** The hexes of a start row and of the two behind it, `behind` being away. */
  const bandOf = (row: number, behind: 1 | -1) => {
    const first = rowWithin(row, size.radius);
    return Array.from({ length: board.count }, (_, i) => ({
      i,
      back: (board.r[i]! - first) * behind,
    })).filter(({ back }) => back >= 0 && back <= 2);
  };
  const band = { north: bandOf(rows.north, -1), south: bandOf(rows.south, 1) };

  const rowHexes = (side: 'north' | 'south') =>
    band[side].filter(({ back }) => back === 0).map(({ i }) => i);

  const moveGround = (move: GroundMove): IMoveGround => {
    const steps = stepCosts(board, grid, features, move);
    const { allows } = startNeeds(grid, probeOf(move), state);
    const of = (side: 'north' | 'south') => {
      const open = band[side].filter(
        ({ i }) => !isClosed(features[i]!, move) && allows(coordOf(board, i)),
      );
      const onward = reaching(
        board,
        steps,
        rowHexes(side === 'north' ? 'south' : 'north'),
      );
      return {
        starts: open.filter(({ back }) => back === 0).map(({ i }) => i),
        room: open.filter(({ i }) => onward[i]).length,
      };
    };
    const north = of('north');
    const south = of('south');
    return {
      steps,
      starts: { north: north.starts, south: south.starts },
      room: { north: north.room, south: south.room },
    };
  };

  return {
    board,
    grid,
    features,
    elevation: tiles.map((tile) => tile.elevation),
    rows,
    startArea: { north: band.north.length, south: band.south.length },
    moves: Object.fromEntries(
      GROUND_MOVES.map((move) => [move, moveGround(move)]),
    ) as Record<GroundMove, IMoveGround>,
  };
}

/** 1 for each hex a way leads from to one of `to`, those included. */
function reaching(
  board: IBattlefieldBoard,
  steps: StepCosts,
  to: readonly number[],
): Uint8Array {
  const found = new Uint8Array(board.count);
  for (const i of to) found[i] = 1;
  const queue = [...to];
  for (const at of queue)
    for (let k = 0; k < 6; k++) {
      const before = board.beside[at * 6 + k]!;
      // The step back to `at` is the neighbour's in the opposite direction.
      if (before < 0 || found[before] || !steps[before * 6 + ((k + 3) % 6)])
        continue;
      found[before] = 1;
      queue.push(before);
    }
  return found;
}

/** Movement points from the nearest of `from` to each hex; Infinity if none. */
export function spread(
  board: IBattlefieldBoard,
  steps: StepCosts,
  from: readonly number[],
): Float64Array {
  const paid = new Float64Array(board.count).fill(Infinity);
  const heap = new OpenNodeHeap<{ f: number; seq: number; at: number }>();
  let seq = 0;
  for (const at of from) {
    paid[at] = 0;
    heap.push({ f: 0, seq: seq++, at });
  }
  for (let node = heap.pop(); node; node = heap.pop()) {
    const { f, at } = node;
    if (f > paid[at]!) continue;
    for (let k = 0; k < 6; k++) {
      const step = steps[at * 6 + k]!;
      if (!step) continue;
      const next = board.beside[at * 6 + k]!;
      if (f + step >= paid[next]!) continue;
      paid[next] = f + step;
      heap.push({ f: f + step, seq: seq++, at: next });
    }
  }
  return paid;
}

/**
 * Separate ways across that work from either side: the smaller of the counts
 * from north to south and from south to north, up to `most`.
 */
export function routesAcross(
  board: IBattlefieldBoard,
  { steps, starts }: IMoveGround,
  most: number,
): number {
  const there = separateRoutes(board, steps, starts.north, starts.south, most);
  return separateRoutes(board, steps, starts.south, starts.north, there);
}

/** The flow into a route's first hex, and out of its last. */
const END = -2;

/**
 * Routes from `from` to `to` that share no hex, counted up to `most` (Menger,
 * by augmenting paths). Node 2i is the way into hex i, 2i+1 the way out.
 */
export function separateRoutes(
  board: IBattlefieldBoard,
  steps: StepCosts,
  from: readonly number[],
  to: readonly number[],
  most: number,
): number {
  /** The hex after and before each hex on its route, -1 when on none. */
  const next = new Int32Array(board.count).fill(-1);
  const prev = new Int32Array(board.count).fill(-1);
  const goal = new Set(to);
  let count = 0;
  while (count < most) {
    /** The node each node was reached from: -9 not reached, -3 a start. */
    const via = new Int32Array(board.count * 2).fill(-9);
    const queue: number[] = [];
    const reach = (node: number, by: number) => {
      if (via[node] !== -9) return;
      via[node] = by;
      queue.push(node);
    };
    for (const i of from) if (prev[i] === -1) reach(2 * i, -3);
    let end = -1;
    for (let head = 0; head < queue.length; head++) {
      const node = queue[head]!;
      const i = node >> 1;
      if (!(node & 1)) {
        // Through a free hex, or back along the route that holds it.
        if (prev[i] === -1) reach(node + 1, node);
        else if (prev[i]! >= 0) reach(2 * prev[i]! + 1, node);
        continue;
      }
      if (goal.has(i) && next[i] === -1) {
        end = node;
        break;
      }
      for (let k = 0; k < 6; k++) {
        const to = board.beside[i * 6 + k]!;
        if (steps[i * 6 + k] && next[i] !== to) reach(2 * to, node);
      }
      if (prev[i] !== -1) reach(node - 1, node);
    }
    if (end < 0) break;
    count++;
    const chain: number[] = [];
    for (let node = end; node !== -3; node = via[node]!) chain.push(node);
    chain.reverse();
    // Take up the flow the chain runs against, then lay the new one.
    const moves = chain
      .slice(1)
      .map((node, k) => [chain[k]!, node] as const)
      .filter(([a, b]) => a >> 1 !== b >> 1);
    for (const [a, b] of moves) {
      if (a & 1) continue;
      const [before, after] = [b >> 1, a >> 1];
      if (next[before] === after) next[before] = -1;
      if (prev[after] === before) prev[after] = -1;
    }
    for (const [a, b] of moves) {
      if (!(a & 1)) continue;
      next[a >> 1] = b >> 1;
      prev[b >> 1] = a >> 1;
    }
    prev[chain[0]! >> 1] = END;
    next[end >> 1] = END;
  }
  return count;
}
