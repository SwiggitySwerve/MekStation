/**
 * Hexes of a battlefield by index, with value noise, path search and spreading
 * distance. See RULES.md for the arithmetic this folder keeps to.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IStartRows } from '@/types/battlefield/Battlefield';

import {
  AXIAL_DIRECTION_DELTAS,
  type IHexCoordinate,
} from '@/types/gameplay/HexGridInterfaces';
import { boardHexes, type IBoardSize } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { OpenNodeHeap } from '@/utils/gameplay/movement/pathfinding';

/**
 * The hexes of a board by index. One object for each size, shared by all maps
 * on the usual start rows; a map for other rows copies it with its own `rows`.
 */
export interface IBattlefieldBoard {
  readonly size: IBoardSize;
  /** Of a hexagon. What a rectangle also has is read from the facts below. */
  readonly radius: number;
  /** Hexes from the middle to the sides, along the rows. */
  readonly halfWide: number;
  /** Rows from the middle to the ends. */
  readonly halfLong: number;
  /** The radius of the hexagon that has about as many hexes. */
  readonly sizeClass: number;
  readonly count: number;
  readonly q: readonly number[];
  readonly r: readonly number[];
  /**
   * Plane position with hex centres one apart, turned so that `v` runs from one
   * side to the other: a start row is a line of equal `v`.
   */
  readonly u: readonly number[];
  readonly v: readonly number[];
  /** The neighbours of each hex that are on the board. */
  readonly near: readonly (readonly number[])[];
  /** Six for each hex in the order of AXIAL_DIRECTION_DELTAS, -1 off the board. */
  readonly beside: Int16Array;
  readonly onEdge: readonly boolean[];
  /** The start rows of the map. */
  readonly rows: IStartRows;
  /** The index of the hex at a coordinate, -1 off the board. */
  readonly at: (q: number, r: number) => number;
}

/** The hexes of the largest hexagon, of radius 17. */
const LARGEST_HEXAGON = 919;

/**
 * Whether a board is larger than every hexagon on offer and the first two
 * rectangles. Counts that were set for those go by the area or the length here,
 * and only here: the maps of the others stay what they are.
 */
export const isGreat = ({ count }: Pick<IBattlefieldBoard, 'count'>): boolean =>
  count > LARGEST_HEXAGON;

/** How far apart two rows are, with hex centres one apart. */
export const ROW_HEIGHT = 0.8660254;

const boards = new Map<string, IBattlefieldBoard>();

/** The board of a size, built on first use. */
export function boardOf(size: IBoardSize): IBattlefieldBoard {
  const { radius, halfWidth } = size;
  const key = `${radius} ${halfWidth}`;
  const known = boards.get(key);
  if (known) return known;
  const hexes = boardHexes(size);
  const index = new Map(hexes.map((h, i) => [`${h.q},${h.r}`, i]));
  const at = (q: number, r: number) => index.get(`${q},${r}`) ?? -1;
  const beside = new Int16Array(hexes.length * 6);
  hexes.forEach((h, i) =>
    AXIAL_DIRECTION_DELTAS.forEach((step, k) => {
      beside[i * 6 + k] = at(h.q + step.q, h.r + step.r);
    }),
  );
  const near = hexes.map((_, i) =>
    Array.from(beside.subarray(i * 6, i * 6 + 6)).filter((n) => n >= 0),
  );
  const board: IBattlefieldBoard = {
    size,
    radius,
    halfWide: halfWidth ?? radius,
    halfLong: radius,
    // A hexagon of radius n has 1 + 3n(n + 1) hexes.
    sizeClass: Math.round((Math.sqrt(12 * hexes.length - 3) - 3) / 6),
    count: hexes.length,
    q: hexes.map((h) => h.q),
    r: hexes.map((h) => h.r),
    u: hexes.map((h) => h.q + h.r / 2),
    v: hexes.map((h) => h.r * ROW_HEIGHT),
    near,
    beside,
    onEdge: near.map((n) => n.length < 6),
    at,
    rows: {
      north: startRowOf('opponent', size),
      south: startRowOf('player', size),
    },
  };
  boards.set(key, board);
  return board;
}

/** How far from the middle row the start row on a hex's side of the map is. */
export const rowBeside = (board: IBattlefieldBoard, i: number): number =>
  Math.abs(board.r[i]! < 0 ? board.rows.north : board.rows.south);

/** Where the hex of an index lies. */
export const coordOf = (
  board: IBattlefieldBoard,
  i: number,
): IHexCoordinate => ({ q: board.q[i]!, r: board.r[i]! });

/** Steps between two hexes of the board. */
export const hexGap = (
  board: IBattlefieldBoard,
  i: number,
  j: number,
): number => hexDistance(coordOf(board, i), coordOf(board, j));

/**
 * The hex whose centre is nearest to a point, of those that `may`. Of equally
 * near ones the lowest index; hex 0 when none may.
 */
export function nearestTo(
  board: IBattlefieldBoard,
  u: number,
  v: number,
  may: (i: number) => boolean = () => true,
): number {
  let best = 0;
  let bestGap = Infinity;
  for (let i = 0; i < board.count; i++) {
    const du = board.u[i]! - u;
    const dv = board.v[i]! - v;
    const gap = du * du + dv * dv;
    if (gap < bestGap && may(i)) {
      best = i;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Side of the square of random values that the noise repeats; a power of two.
 * Patches of 3 hexes come back after 48, so a great board has twice as many.
 */
const LATTICE = 16;

/** Smooth noise in about -1..1; `width` is the size of a patch in hexes. */
export function noiseField(
  board: IBattlefieldBoard,
  random: SeededRandom,
  width: number,
  octaves = 2,
): Float64Array {
  const out = new Float64Array(board.count);
  const side = isGreat(board) ? 2 * LATTICE : LATTICE;
  let weight = 1;
  let total = 0;
  let size = width;
  for (let octave = 0; octave < octaves; octave++) {
    const values = Array.from(
      { length: side * side },
      () => random.next() * 2 - 1,
    );
    const shiftU = random.next() * side;
    const shiftV = random.next() * side;
    const at = (x: number, y: number) =>
      values[(y & (side - 1)) * side + (x & (side - 1))]!;
    for (let i = 0; i < board.count; i++) {
      const x = board.u[i]! / size + shiftU + side;
      const y = board.v[i]! / size + shiftV + side;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      out[i]! += (top + (low - top) * sy) * weight;
    }
    total += weight;
    weight /= 2;
    size /= 2;
  }
  for (let i = 0; i < board.count; i++) out[i]! /= total * 0.75;
  return out;
}

/**
 * Cheapest way from any start to a goal, both ends included; `cost` is Infinity
 * where closed. Null when no goal can be reached.
 */
export function cheapestWay(
  board: IBattlefieldBoard,
  starts: readonly number[],
  isGoal: (i: number) => boolean,
  cost: (from: number, to: number) => number,
): number[] | null {
  const paid = new Float64Array(board.count).fill(Infinity);
  const from = new Int32Array(board.count).fill(-1);
  const done = new Uint8Array(board.count);
  const heap = new OpenNodeHeap<{ f: number; seq: number; at: number }>();
  let seq = 0;
  for (const at of starts) {
    paid[at] = 0;
    heap.push({ f: 0, seq: seq++, at });
  }
  for (let node = heap.pop(); node; node = heap.pop()) {
    const { at } = node;
    if (done[at]) continue;
    done[at] = 1;
    if (isGoal(at)) {
      const way = [at];
      for (let i = from[at]!; i >= 0; i = from[i]!) way.push(i);
      return way.reverse();
    }
    for (const next of board.near[at]!) {
      if (done[next]) continue;
      const f = paid[at]! + cost(at, next);
      if (f < paid[next]!) {
        paid[next] = f;
        from[next] = at;
        heap.push({ f, seq: seq++, at: next });
      }
    }
  }
  return null;
}

/**
 * Steps from the nearest source hex, and the position in `sources` of that
 * source. With no sources every hex has 9999 and -1.
 */
export function spreadFrom(
  board: IBattlefieldBoard,
  sources: readonly number[],
): { readonly gap: Int16Array; readonly owner: Int32Array } {
  const gap = new Int16Array(board.count).fill(9999);
  const owner = new Int32Array(board.count).fill(-1);
  const queue: number[] = [];
  sources.forEach((i, at) => {
    if (gap[i] === 0) return;
    gap[i] = 0;
    owner[i] = at;
    queue.push(i);
  });
  for (const i of queue)
    for (const n of board.near[i]!)
      if (gap[n] === 9999) {
        gap[n] = gap[i]! + 1;
        owner[n] = owner[i]!;
        queue.push(n);
      }
  return { gap, owner };
}

/** Cuts corners, so that a course never touches itself. */
export function withoutLoops(
  board: IBattlefieldBoard,
  way: readonly number[],
): number[] {
  const out: number[] = [];
  for (let i = 0; i < way.length; ) {
    out.push(way[i]!);
    let next = i + 1;
    for (let j = way.length - 1; j > i + 1; j--)
      if (hexGap(board, way[i]!, way[j]!) <= 1) {
        next = way[i] === way[j] ? j + 1 : j;
        break;
      }
    i = next;
  }
  return out;
}

/**
 * The longest stretch of a line that reads as straight: the greatest distance
 * between two of its hexes where none between them lies more than three
 * quarters of a hex off the direct line.
 */
export function straightest(
  board: IBattlefieldBoard,
  line: readonly number[],
): number {
  const { u, v } = board;
  let most = 0;
  for (let a = 0; a < line.length; a++)
    for (let b = a + 1; b < line.length; b++) {
      const du = u[line[b]!]! - u[line[a]!]!;
      const dv = v[line[b]!]! - v[line[a]!]!;
      const long = Math.sqrt(du * du + dv * dv);
      if (long <= most) continue;
      let k = a + 1;
      while (
        k < b &&
        Math.abs(
          (u[line[k]!]! - u[line[a]!]!) * dv -
            (v[line[k]!]! - v[line[a]!]!) * du,
        ) <=
          0.75 * long
      )
        k++;
      if (k === b) most = long;
    }
  return most;
}
