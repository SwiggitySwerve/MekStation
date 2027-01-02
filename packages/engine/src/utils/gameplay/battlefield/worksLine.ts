/**
 * Where a line of works runs: the way from side to side before the holder's start
 * row that suits a defender best, the stretch of it that is held and its gaps.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { MapSide } from '@/types/battlefield/Battlefield';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { rowsFromFront } from '@/utils/gameplay/deployRows';

import { cheapestWay, coordOf, noiseField, withoutLoops } from './board';
import {
  type IBattlefieldDraft,
  between,
  clamp,
  DRY,
  isStart,
  isWet,
  range,
} from './draft';
import { type ISettlementWork, lotsOf, waysOf } from './settlement/site';

/** The ground as the holder of the works sees it, the same code for both sides. */
export interface IFront {
  readonly draft: IBattlefieldDraft;
  readonly holder: MapSide;
  /** Rows from the front, the middle of the map, on the holder's half. */
  readonly fromFront: (i: number) => number;
  /** Rows a hex lies before the holder's start row; below 0 behind it. */
  readonly out: (i: number) => number;
  /** The hexes `rows` nearer to the enemy, in a cone of 60 degrees. */
  readonly ahead: (i: number, rows: number) => readonly number[];
  /** The two neighbours away from the enemy. */
  readonly behind: (i: number) => readonly number[];
  /** Hexes of lanes, roads and squares: ways through that stay open. */
  readonly kept: ReadonlySet<number>;
  /** Houses, tanks and yards: no way through, and nothing fits there. */
  readonly lots: ReadonlySet<number>;
  /** The land the holder reaches without wading, so no island in a lake. */
  readonly land: ReadonlySet<number>;
}

/** Looks at a draft and what is built on it from the side of the holder. */
export function frontOf(work: ISettlementWork, holder: MapSide): IFront {
  const { draft } = work;
  const { board, lanes, depth, ice } = draft;
  const lots = lotsOf(work);
  const side = holder === 'south' ? 1 : -1;
  // What one row nearer to the enemy adds to `r`.
  const s = -side;
  const beside = (i: number, steps: readonly (readonly [number, number])[]) =>
    steps
      .map(([q, r]) => board.at(board.q[i]! + q, board.r[i]! + r))
      .filter((j) => j >= 0);
  const fromFront = (i: number) => rowsFromFront(side, coordOf(board, i));
  const start = rowsFromFront(side, { q: 0, r: board.rows[holder] });
  const out = (i: number) => start - fromFront(i);
  const isLand = (i: number) => depth[i]! <= 0 || ice[i] === 1;
  const land = new Set(
    range(board.count).filter((i) => out(i) <= 0 && isLand(i)),
  );
  // A set gives out what is added to it on the way too.
  for (const i of land)
    for (const n of board.near[i]!) if (isLand(n)) land.add(n);
  return {
    draft,
    holder,
    fromFront,
    out,
    ahead: (i, rows) =>
      beside(
        i,
        range(rows + 1).map((k) => [-s * k, s * rows] as const),
      ),
    behind: (i) =>
      beside(i, [
        [0, -s],
        [s, -s],
      ]),
    // A house can stand on a lane.
    kept: new Set(
      [...lanes.flat(), ...waysOf(work)].filter((i) => !lots.has(i)),
    ),
    lots,
    land,
  };
}

/** Ground nothing is built on: it does not hold, or cannot be dug. */
const UNFIT: ReadonlySet<TerrainType | undefined> = new Set([
  TerrainType.Swamp,
  TerrainType.Ice,
]);

/**
 * Whether works may be built here: dry firm ground without ice that the holder
 * reaches, off lanes, roads, lots and start rows.
 */
export const mayBuild = (
  { draft, kept, lots, land }: IFront,
  i: number,
): boolean =>
  land.has(i) &&
  !isWet(draft, i) &&
  !UNFIT.has(draft.ground[i]) &&
  !kept.has(i) &&
  !lots.has(i) &&
  !isStart(draft.board, i);

/** The part of these hexes that `are`, 0 to 1. */
const part = (hexes: readonly number[], are: (i: number) => boolean): number =>
  hexes.filter(are).length / Math.max(1, hexes.length);

/** What a step into another row costs. */
const BEND = 0.45;

/** The line keeps within this many rows of the start row. */
const BAND = 4;

/**
 * What a hex costs the line, Infinity out of its band. Cheap is ground that
 * looks down on the four rows ahead, with lower ground behind it and water two
 * or three rows ahead; dear are woods ahead, a slope that rises behind, and
 * water beside or behind. Where the ground says nothing the line is bowed to
 * the enemy, its flanks bent back, and a little ragged.
 */
function groundPrice(
  { draft, fromFront, out, ahead, behind, kept, lots }: IFront,
  random: SeededRandom,
  half: number,
): Float64Array {
  const { board, level, woods } = draft;
  const ragged = noiseField(board, random, 4, 1);
  const bow = between(random, 1.2, 2.2);
  const lean = between(random, -0.6, 0.6);
  const wet = (j: number) => isWet(draft, j);
  const price = new Float64Array(board.count).fill(Infinity);
  for (let i = 0; i < board.count; i++) {
    const rows = out(i);
    // Never over the middle of the map.
    if (rows < 1 || rows > BAND || fromFront(i) <= 0) continue;
    const aside = board.u[i]! / half;
    const wish = 1.5 + bow * (1 - aside * aside) + lean * aside;
    let cost = 3 + Math.abs(rows - wish) * 0.9 + ragged[i]! * 1.3;
    if (wet(i)) cost += 5;
    else if (UNFIT.has(draft.ground[i]) || lots.has(i)) cost += 3;
    else if (kept.has(i)) cost += 1.5;
    if (board.onEdge[i]) cost += 3;

    const view = range(BAND).flatMap((k) => ahead(i, k + 1));
    const mean =
      view.reduce((sum, j) => sum + level[j]!, 0) / Math.max(1, view.length);
    cost -= clamp(level[i]! - mean, -1.5, 1.5) * 1.1;
    cost += part(view, (j) => woods[j] === 2) * 1.2;

    const back = behind(i);
    if (back.some((j) => level[j]! > level[i]!)) cost += 0.9;
    else if (back.some((j) => level[j]! < level[i]!)) cost -= 0.3;
    // Nobody fights with a river at his back.
    if ([...back, ...back.flatMap(behind)].some(wet)) cost += 3;
    if (board.near[i]!.some(wet)) cost += 0.7;
    else if ([...ahead(i, 2), ...ahead(i, 3)].some(wet)) cost -= 0.8;
    price[i] = Math.max(0.3, cost);
  }
  return price;
}

/** The stretch of ground chosen for the works. */
export interface ILine {
  /** Every hex of the stretch from one end to the other, water and gaps too. */
  readonly way: readonly number[];
  readonly gaps: readonly number[];
}

/** How many separate runs of places in `way` hold hexes that `are`. */
const runs = (way: readonly number[], are: (i: number) => boolean): number =>
  way.filter((i, at) => are(i) && !(at > 0 && are(way[at - 1]!))).length;

/** How much a hex at the end of a line gains where the flank rests on something. */
const ANCHOR = 0.35;
/** What a single hex cut off at the end of a line costs. */
const STUB = 0.6;

/**
 * The stretch of a way with `held` hexes to hold and `gaps` left open. The best
 * has cheap ground, lies near the middle, is cut by little water and rests its
 * ends on water, a steep step or the edge of the map. None has a piece cut off
 * by water or swamp of less than a quarter of the line: nobody could hold it.
 */
function stretchOf(
  front: IFront,
  way: readonly number[],
  price: Float64Array,
  { held, gaps }: { readonly held: number; readonly gaps: number },
): readonly number[] | undefined {
  const { draft, kept } = front;
  const { board, level } = draft;
  const holds = way.map((i) => mayBuild(front, i));
  const open = (i: number) => kept.has(i);
  const rests = (at: number, beyond: number) => {
    const i = way[at]!;
    const next = way[beyond];
    return (
      board.onEdge[i] ||
      (next !== undefined && isWet(draft, next)) ||
      board.near[i]!.some((n) => Math.abs(level[n]! - level[i]!) > 1)
    );
  };
  /** The fewest hexes to hold in a row, gaps aside, of way[from] to way[to]. */
  const shortest = (from: number, to: number) => {
    const pieces = [0];
    for (let at = from; at <= to; at++) {
      if (holds[at]) pieces[0]!++;
      else if (!open(way[at]!) && pieces[0]! > 0) pieces.unshift(0);
    }
    return Math.min(...pieces);
  };
  let best: readonly number[] | undefined;
  let least = Infinity;
  for (let from = 0; from < way.length; from++) {
    if (!holds[from]) continue;
    let count = 0;
    let sum = 0;
    for (let to = from; to < way.length; to++) {
      if (!holds[to]) continue;
      count++;
      sum += price[way[to]!]!;
      const stretch = way.slice(from, to + 1);
      const wanted = held + Math.max(0, gaps - runs(stretch, open));
      if (count < wanted) continue;
      // A crossing just before the end: a stretch that starts later is exact.
      if (count > wanted || shortest(from, to) < Math.ceil(held / 4)) break;
      const middle = (board.u[way[from]!]! + board.u[way[to]!]!) / 2;
      const score =
        sum / count +
        (Math.abs(middle) / board.radius) * 1.5 +
        (stretch.filter((i) => isWet(draft, i)).length / count) * 2 +
        (holds[from + 1] ? 0 : STUB) +
        (holds[to - 1] ? 0 : STUB) -
        (rests(from, from - 1) ? ANCHOR : 0) -
        (rests(to, to + 1) ? ANCHOR : 0);
      if (score < least) {
        least = score;
        best = stretch;
      }
      break;
    }
  }
  return best;
}

/**
 * The hexes of a stretch left open: every lane and road on it and, where these
 * cross it fewer than `wanted` times, places about a third in from the ends (the
 * middle for a single gap), first the one farthest from a crossing.
 */
function gapsOf(
  front: IFront,
  way: readonly number[],
  wanted: number,
): readonly number[] {
  const { draft, kept, ahead, behind } = front;
  const open = way.filter((i) => kept.has(i));
  const missing = wanted - runs(way, (i) => kept.has(i));
  const last = way.length - 1;
  const crossings = way.flatMap((i, at) => (kept.has(i) ? [at] : []));
  const room = (at: number) =>
    Math.min(last, ...crossings.map((other) => Math.abs(other - at)));
  const places = (wanted === 1 ? [1 / 2] : [1 / 3, 2 / 3])
    .map((share) => share * last)
    .toSorted((a, b) => room(b) - room(a) || a - b);
  /** Trees and steps that make a hex a poor way through. */
  const rough = (i: number) =>
    draft.woods[i]! +
    [...ahead(i, 1), ...behind(i)].filter(
      (n) => isWet(draft, n) || Math.abs(draft.level[n]! - draft.level[i]!) > 1,
    ).length;
  for (const place of places.slice(0, Math.max(0, missing))) {
    const [chosen] = way
      .map((i, at) => ({
        i,
        cost: Math.abs(at - place) + rough(i) * 0.6,
        // Two hexes from an end where there is room, and not beside a gap.
        may:
          Math.min(at, last - at) >= Math.min(2, last / 2) &&
          mayBuild(front, i) &&
          !open.some((gap) => draft.board.near[gap]!.includes(i)),
      }))
      .filter(({ may }) => may)
      .toSorted((a, b) => a.cost - b.cost || a.i - b.i);
    if (chosen) open.push(chosen.i);
  }
  return open;
}

/**
 * The line for the holder, or nothing where the ground has no room for one with
 * so many hexes to hold and gaps. `wish` makes a hex cheaper by so much.
 */
export function findLine(
  front: IFront,
  random: SeededRandom,
  amounts: { readonly held: number; readonly gaps: number },
  wish: (i: number) => number = () => 0,
): ILine | undefined {
  const { board } = front.draft;
  const length = amounts.held + amounts.gaps;
  const half = Math.min(
    board.radius - 1.5,
    length / 2 + board.radius * 0.25,
    // No wider than the widest row of the band: before a start row near the edge
    // all of them are short.
    board.radius - 0.5 - (Math.abs(board.rows[front.holder]) - BAND) / 2,
  );
  const price = groundPrice(front, random, half).map((cost, i) =>
    Math.max(0.3, cost - wish(i)),
  );
  const { level, depth } = front.draft;
  const way = cheapestWay(
    board,
    range(board.count).filter(
      (i) => price[i]! < Infinity && Math.abs(board.u[i]! + half) <= 0.5,
    ),
    (i) => board.u[i]! >= half,
    (from, to) => {
      // Always on towards the other side, so the line never doubles back.
      const on = board.u[to]! - board.u[from]!;
      if (on <= 0) return Infinity;
      const step =
        depth[from] === DRY && depth[to] === DRY
          ? Math.abs(level[from]! - level[to]!)
          : 0;
      // Paid by the way made: a slanted step makes half a hex, and to bend costs
      // little.
      return (
        price[to]! * on + (on < 1 ? BEND : 0) + step * (step > 1 ? 2 : 0.5)
      );
    },
  );
  if (!way) return undefined;
  const stretch = stretchOf(front, withoutLoops(board, way), price, amounts);
  if (!stretch) return undefined;
  const gaps = gapsOf(front, stretch, amounts.gaps);
  return runs(stretch, (i) => gaps.includes(i)) < amounts.gaps
    ? undefined
    : { way: stretch, gaps };
}
