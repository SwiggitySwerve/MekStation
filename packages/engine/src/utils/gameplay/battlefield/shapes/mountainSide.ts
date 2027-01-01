/** The shape of a mountain along one flank, with the low ground beside it. */
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { OpenNodeHeap } from '@/utils/gameplay/movement/pathfinding';

import {
  cheapestWay,
  hexGap,
  nearestTo,
  noiseField,
  ROW_HEIGHT,
} from '../board';
import {
  type IBattlefieldDraft,
  between,
  clamp,
  parts,
  pick,
  range,
} from '../draft';

/**
 * Most levels between neighbours. The tilted table view sets the height of every
 * level by the highest step of the map, so one higher cliff would flatten it all.
 */
const CLIFF = 4;

/** What a hex belongs to, from the low ground up. */
const LOW = 0;
const SPUR = 1;
const SHELF = 2;
/** The lower cliff with the ledge on it. */
const LEDGE = 3;
/** The ground behind the upper cliff. */
const TOP = 4;

/** An arm of the mountain that reaches into the low ground. */
interface ISpur {
  readonly v: number;
  readonly long: number;
  readonly wide: number;
  /** How far it turns to one end of the board for each hex outward. */
  readonly lean: number;
}

/**
 * A value that changes smoothly along the length of the board, drawn anew
 * between `low` and `high` for about every `pitch` rows.
 */
function along(
  { board, random }: IBattlefieldDraft,
  pitch: number,
  low: number,
  high: number,
): (i: number) => number {
  const knots = range(Math.ceil((2 * board.halfLong) / pitch) + 2).map(() =>
    between(random, low, high),
  );
  const shift = random.next();
  return (i) => {
    const at = (board.r[i]! + board.halfLong) / pitch + shift;
    const k = Math.floor(at);
    const part = at - k;
    return (
      knots[k]! + (knots[k + 1]! - knots[k]!) * part * part * (3 - 2 * part)
    );
  };
}

/** Spurs at uneven distances, none across a start row. */
function spursOf({ board, random }: IBattlefieldDraft, strip: number): ISpur[] {
  const { halfLong } = board;
  const spurs: ISpur[] = [];
  for (
    let r = -halfLong + between(random, 8, 11);
    r < halfLong - 7;
    r += between(random, 7, 13)
  )
    spurs.push({
      v: r * ROW_HEIGHT,
      long: strip * between(random, 0.3, 0.8),
      wide: between(random, 1.5, 3.4),
      lean: between(random, -0.8, 0.8),
    });
  return spurs;
}

/** Most levels a way up rises for each hex. */
const WHEELS = 1;
const WALKERS = 2;

/**
 * Cuts a way up from `from` to the nearest hex that `isGoal`, rising at most
 * `steep` levels for each hex. Ways keep off each other and off the edge.
 * Returns whether there is one.
 */
function ramp(
  { board, height, limit, ground }: IBattlefieldDraft,
  from: number,
  isGoal: (i: number) => boolean,
  steep: number,
  taken: Set<number>,
  price: (i: number) => number,
): boolean {
  const start = height[from]!;
  const way = cheapestWay(
    board,
    [from],
    (i) =>
      isGoal(i) &&
      !taken.has(i) &&
      hexGap(board, from, i) * steep >= Math.abs(height[i]! - start),
    (_, to) => (taken.has(to) || board.onEdge[to] ? 60 : 1 + price(to)),
  );
  if (!way || way.some((i) => taken.has(i))) return false;
  const rise = height[way.at(-1)!]! - start;
  const on = new Map(
    way.map((i, k) => [i, start + Math.round((rise * k) / (way.length - 1))]),
  );
  // What stands higher above its surroundings is lowered later, which would
  // break the way.
  const isSteep = ([i, at]: readonly [number, number]) =>
    board.near[i]!.some((n) => at - (on.get(n) ?? height[n]!) > limit[i]!);
  if (Array.from(on).some(isSteep)) return false;
  for (const [i, at] of on) {
    height[i] = at;
    ground[i] = TerrainType.Clear;
  }
  for (const i of way) for (const n of [i, ...board.near[i]!]) taken.add(n);
  return true;
}

/**
 * Raises what lies lower than all ways to it from the hex `from`, on the open
 * ground, until it is at most one level below the lowest of them: no hollow is
 * closed in.
 */
function fillHollows({ board, height }: IBattlefieldDraft, from: number): void {
  const seen = new Uint8Array(board.count);
  const heap = new OpenNodeHeap<{ f: number; seq: number; at: number }>();
  let seq = 0;
  const reach = (at: number, f: number) => {
    seen[at] = 1;
    heap.push({ f, seq: seq++, at });
  };
  reach(from, 0);
  for (let node = heap.pop(); node; node = heap.pop())
    for (const n of board.near[node.at]!) {
      if (seen[n]) continue;
      height[n] = Math.max(height[n]!, node.f - 1);
      reach(n, Math.max(height[n]!, node.f));
    }
}

/**
 * Lays a mountain along the flank the site names, or one drawn: a wall of two
 * cliffs with a ledge between them, a shelf at its foot and spurs into the low
 * ground. The wall is broad and high in one place and thin and low in another;
 * it stands back from both start rows. Ways for wheels lead up to the shelf, and
 * one from there to the ledge. A way for walkers, two levels to a hex, leads
 * from the shelf to each large part of the top that has room for one.
 */
export function mountainSide(draft: IBattlefieldDraft): void {
  const { board, random, height, limit, site } = draft;
  const { halfWide, halfLong, rows } = board;
  const drawn = random.next() < 0.5 ? 'left' : 'right';
  // The player starts in the south and looks north, so west is on the left.
  const side = (site.mountainOn ?? drawn) === 'left' ? -1 : 1;
  const deep = 5 + halfWide * 0.4;
  const spurs = spursOf(draft, 2 * halfWide - deep);
  const winding = noiseField(board, random, 5);
  const low = noiseField(board, random, 5);
  const high = noiseField(board, random, 4);
  const broken = noiseField(board, random, 2.5);
  const shelfTop = 3 + random.nextInt(2);
  const depth = along(draft, 9, 0.75, 1.2);
  const shelfWide = along(draft, 7, 1, 7);
  const ledgeWide = along(draft, 6, 0.8, 2.6);
  const wallTop = along(draft, 7, 4.5, 7.5);

  // Rocks stand in the low ground, off the start rows.
  const rocks = new Set(
    parts(
      board,
      (i) => high[i]! > 0.5 && Math.abs(board.r[i]!) < rows.south - 2,
    )
      .filter(({ length }) => length >= 3)
      .flat(),
  );

  const zone = new Uint8Array(board.count);
  for (let i = 0; i < board.count; i++) {
    // 1 from the start rows outward, 0 from 4 rows before them.
    const nearStart = clamp(Math.abs(board.r[i]!) - rows.south + 4, 0, 4) / 4;
    // Hexes from the foot of the mountain, above 0 on it.
    const x =
      side * board.u[i]! -
      halfWide +
      deep * (depth(i) - 0.35 * nearStart) -
      winding[i]! * 2.2;
    const arm = Math.max(
      0,
      ...spurs.map(({ v, long, wide, lean }) => {
        const off =
          Math.abs(board.v[i]! - v - Math.min(0, x) * lean) /
          (wide * (1 + broken[i]! * 0.35));
        return off < 1 ? long * (1 - off * off) : 0;
      }),
    );
    // Wherever the shelf is broad, some wall is left behind it.
    const flank = x + halfWide - side * board.u[i]!;
    const inWall = x - Math.min(shelfWide(i), Math.max(1, flank - 2.5));
    if (inWall > 0) {
      zone[i] = inWall <= ledgeWide(i) ? LEDGE : TOP;
      height[i] =
        shelfTop +
        (zone[i] === LEDGE
          ? 3 + (high[i]! > 0.2 ? 1 : 0)
          : Math.round(
              wallTop(i) + high[i]! * 1.4 + Math.min(2, inWall * 0.25),
            ));
    } else if (x > 0) {
      zone[i] = SHELF;
      height[i] = shelfTop + (high[i]! > 0.55 ? 1 : 0);
    } else if (x > -arm) {
      zone[i] = SPUR;
      height[i] = Math.max(
        2,
        Math.round(shelfTop + 0.5 + x * 0.25 + broken[i]! * 0.8),
      );
    } else {
      const rock = rocks.has(i);
      height[i] = Math.round(clamp(0.6 + low[i]! * 1.1, 0, 2)) + (rock ? 2 : 0);
      limit[i] = rock ? 2 : 1;
      continue;
    }
    limit[i] = CLIFF;
  }

  const far = nearestTo(
    board,
    -side * halfWide,
    rows.south * ROW_HEIGHT,
    (i) => zone[i] === LOW,
  );
  const open = parts(board, (i) => zone[i] === LOW).find((part) =>
    part.includes(far),
  )!;

  const taken = new Set<number>();
  const wander = noiseField(board, random, 3);
  /**
   * Cuts a way up near a row, from a hex of `from` next to what it climbs. It
   * enters the top only where that is its goal, so that it does not split it.
   */
  const climb = (
    r: number,
    reach: number,
    from: readonly number[],
    beside: (zone: number) => boolean,
    isGoal: (i: number) => boolean,
    steep: number,
  ) =>
    from
      .filter(
        (i) =>
          !taken.has(i) &&
          Math.abs(board.r[i]! - r) <= reach &&
          board.near[i]!.some((n) => beside(zone[n]!)),
      )
      .toSorted((a, b) => wander[a]! - wander[b]!)
      .some((foot) =>
        ramp(draft, foot, isGoal, steep, taken, (i) =>
          zone[i] === TOP && !isGoal(i) ? Infinity : 1 + wander[i]!,
        ),
      );
  for (let r = -halfLong + 5; r <= halfLong - 5; r += 8)
    climb(
      r,
      3,
      open,
      (z) => z === SPUR || z === SHELF,
      (i) => zone[i] === SHELF,
      WHEELS,
    );
  const shelf = range(board.count).filter((i) => zone[i] === SHELF);
  const isWall = (z: number) => z >= LEDGE;
  /** Cuts a way from the shelf near a row, or else from anywhere on it. */
  const climbWall = (
    r: number,
    isGoal: (i: number) => boolean,
    steep: number,
  ) =>
    climb(r, 6, shelf, isWall, isGoal, steep) ||
    climb(r, 2 * halfLong, shelf, isWall, isGoal, steep);
  const tops = parts(board, (i) => zone[i] === TOP)
    .filter(({ length }) => length > 10)
    .toSorted((a, b) => b.length - a.length);
  const rowsUp = tops.map((top) => {
    const r = board.r[pick(random, top)]!;
    const on = new Set(top);
    climbWall(r, (i) => on.has(i), WALKERS);
    return r;
  });
  climbWall(
    halfLong * (rowsUp[0]! > 0 ? -0.45 : 0.45),
    (i) => zone[i] === LEDGE,
    WHEELS,
  );
  // Last, as a way up is laid over low ground too and may cut some of it off.
  fillHollows(draft, far);

  draft.ridge = {
    across: false,
    crest: new Set(range(board.count).filter((i) => zone[i]! >= LEDGE)),
    passes: new Set(),
    foot: [],
  };
}
