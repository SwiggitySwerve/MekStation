/**
 * The canyon of a long or wide board: a gorge from one force to the other, or
 * between them. Hexagons have the one in `canyon.ts`; both cut their ravines
 * with `ravines.ts`.
 */
import {
  type IBattlefieldBoard,
  cheapestWay,
  hexGap,
  noiseField,
  spreadFrom,
} from '../board';
import {
  type IBattlefieldDraft,
  between,
  clamp,
  parts,
  pick,
  range,
} from '../draft';
import { canyonRunsOn } from '../pairs';
import { settle } from '../slopes';
import { cutRavines, type RavineHex } from './ravines';
import { CLIFF, type Direction, course } from './shapeTools';

/** Hexes of breadth for which there is one gorge, where they run side by side. */
const GORGE_EVERY = 24;
/** Hexes of a gorge from one bend to the next. */
const BEND_EVERY = 12;
/** Hexes of a gorge from one side canyon of a bank to the next. */
const SIDE_CANYON_EVERY = 8;
/** Level of the floor beside the river or dry bed, which lies at 0. */
const FLOOR = 1;
/** A rock of fewer hexes than this is taken away. */
const ROCK = 4;
/** How often a canyon is drawn anew for a bank without room for side canyons. */
const DRAWS = 20;

/** Lays out a canyon; again until each bank has two ways down to the floor. */
export function gorge(draft: IBattlefieldDraft): void {
  for (let n = 1; !draw(draft) && n < DRAWS; n++);
}

/** The middles of the gorges, from the middle of the board. */
const middles = (half: number, count: number): number[] =>
  range(count).map((n) => (half * (2 * n + 1 - count)) / count);

/** How far a hex lies along a board, 0 to 1, in the direction of the gorge. */
const shareAlong = (board: IBattlefieldBoard, along: boolean) => (i: number) =>
  along
    ? (board.r[i]! + board.halfLong) / (2 * board.halfLong + 1)
    : (board.u[i]! + board.halfWide) / (2 * board.halfWide + 1);

/** One canyon; whether each bank got at least two side canyons. */
function draw(draft: IBattlefieldDraft): boolean {
  const { board, random, site, height, limit } = draft;
  const { halfWide, halfLong, rows } = board;
  const along = canyonRunsOn(board.size, site) === 'along';
  const wide = site.canyonFloor === 'wide';
  const [run, breadth] = along ? [halfLong, halfWide] : [halfWide, halfLong];
  const count = along
    ? Math.max(1, Math.round((2 * halfWide) / GORGE_EVERY))
    : 1;
  /** Half the breadth of the floor beside the course. */
  const half = wide ? 2.7 : 1.5;
  const most = along ? halfWide / count : rows.south;
  const bend = clamp(most - half - 4.5, 1, 6);
  const direction: Direction = along ? [0, 1] : [1, 0];
  const courses = middles(halfWide, count).map((middle) =>
    course(draft, direction, 0, undefined, undefined, {
      middle,
      bend,
      swings: Math.max(2, Math.round((2 * run) / BEND_EVERY)),
    }),
  );
  draft.rivers.length = 0;
  // The others stay dry, a second way for what the river stops.
  draft.rivers.push(pick(random, courses));

  const { gap } = spreadFrom(board, courses.flat());
  const width = noiseField(board, random, 4);
  const low = noiseField(board, random, 5);
  const shoulder = noiseField(board, random, 6);
  const rim = noiseField(board, random, 4);
  const gentle = noiseField(board, random, 4);
  const broken = noiseField(board, random, 2.5);
  const mouth = Math.min(7, rows.south * 0.4);
  const terrace = 4.2 + site.relief * 0.9;
  const rise = 1.6 + site.relief * 2.4;
  const wall = new Uint8Array(board.count);
  for (let i = 0; i < board.count; i++) {
    // 0 in the gorge, 1 from its end on: the start row or the edge of the board.
    const open = along
      ? clamp(
          (Math.abs(board.r[i]!) - rows.south + 1) / mouth +
            1 +
            shoulder[i]! * 0.25,
          0,
          1,
        )
      : clamp((Math.abs(board.u[i]!) - halfWide) / 5 + 1, 0, 1);
    const floor =
      Math.max(1, half + width[i]! * (wide ? 1.5 : 0.9)) +
      open * open * (along ? breadth : 1.6);
    const out = gap[i]! - floor;
    const atStart = Math.abs(board.r[i]!) >= rows.south - 1;
    if (along ? out <= 0 || atStart : out <= 0 && !atStart) {
      height[i] =
        gap[i] === 0
          ? 0
          : FLOOR + Math.max(0, along ? open * low[i]! * 1.3 : 0);
      limit[i] = 1;
      continue;
    }
    wall[i] = 1;
    // The second storey stands back from the gorge, here one hex and there many,
    // and never near a start row.
    const back = 1.2 + Math.max(0, shoulder[i]! + 0.75) * 3.6;
    const quiet = along
      ? 1 - open
      : clamp(
          (rows.south - 1.5 - broken[i]! * 1.5 - Math.abs(board.r[i]!)) / 1.5,
          0,
          1,
        );
    const second = out > back && (along || shoulder[i]! > -0.2);
    height[i] =
      terrace +
      clamp(rim[i]!, -0.6, 1) * 0.7 +
      (second ? (rise + broken[i]! * 0.5) * quiet : 0);
    limit[i] =
      along && open > 0.3
        ? gentle[i]! > 0.1
          ? 1
          : 2
        : second && out > 2
          ? gentle[i]! > 0.25
            ? 1
            : CLIFF
          : CLIFF;
  }
  const share = shareAlong(board, along);
  const fewest = cutRavines(
    draft,
    { courses, along: share, wall },
    {
      // None opens in the funnels at the ends.
      wanted: Math.max(
        2,
        Math.round((2 * run) / SIDE_CANYON_EVERY) - (along ? 2 : 0),
      ),
      spacing: 6,
      mayOpen: (i) =>
        !board.onEdge[i] &&
        (!along || Math.abs(board.r[i]!) < rows.south - mouth * 0.6),
      lay: (from, may, wander) =>
        sideCanyon(draft, from, along, (i) => wall[i] === 1 && may(i), wander),
    },
  );
  // Steep ground is lowered here already, as that may leave a hex standing alone.
  settle(draft);
  height.set(draft.level);
  clearRocks(draft, FLOOR + 2);
  clearRocks(draft, Math.round(terrace) + 2);
  return fewest >= 2;
}

/**
 * Takes away what stands at `least` levels or more in fewer than ROCK hexes:
 * each comes down to the lowest ground beside them all.
 */
function clearRocks({ board, height }: IBattlefieldDraft, least: number): void {
  for (const rock of parts(board, (i) => height[i]! >= least)) {
    if (rock.length >= ROCK) continue;
    const beside = rock.flatMap((i) =>
      board.near[i]!.filter((n) => height[n]! < least),
    );
    const foot = Math.max(FLOOR, Math.min(...beside.map((n) => height[n]!)));
    for (const i of rock) height[i] = foot;
  }
}

/**
 * A side canyon from a mouth in the wall: it winds away from the gorge on the
 * level of the floor and ends in a slope of one level for each hex, short of the
 * edge of the board and of the start rows.
 */
function sideCanyon(
  { board, random, height }: IBattlefieldDraft,
  mouth: number,
  along: boolean,
  may: (i: number) => boolean,
  wander: Float64Array,
): readonly RavineHex[] | undefined {
  const inside = (i: number) =>
    along
      ? board.halfWide - Math.abs(board.u[i]!) >= 2.5
      : Math.abs(board.r[i]!) < board.rows.south - 1 && !board.onEdge[i];
  const free = (i: number) => may(i) && (i === mouth || inside(i));
  const long = between(random, 4, 11);
  const top = (i: number) => Math.round(height[i]!);
  for (let want = Math.floor(long); want >= 3; want--) {
    const way = cheapestWay(
      board,
      [mouth],
      (i) => hexGap(board, mouth, i) >= want,
      (_, to) => {
        const rough = 1 + clamp(wander[to]!, -1, 1);
        return free(to) ? 0.5 + rough * rough * 2.5 : Infinity;
      },
    );
    if (!way || !way.every(free)) continue;
    const on = new Set(way);
    const ends = board.near[way.at(-1)!]!.filter(
      (n) => may(n) && !on.has(n),
    ).map(top);
    if (ends.length === 0) continue;
    const end = Math.min(...ends) - 1;
    if (way.length < end) continue;
    const out = way.map(
      (i, k) => [i, Math.max(FLOOR, end - (way.length - 1 - k))] as const,
    );
    // Broader where it is level.
    const broad = out
      .filter(([, level]) => level === FLOOR)
      .flatMap(([i], k) =>
        board.near[i]!.filter((n) => free(n) && !on.has(n))
          .toSorted((a, b) => wander[a]! - wander[b]!)
          .slice(0, k === 0 ? 2 : wander[i]! < 0 ? 1 : 0),
      );
    return [...Array.from(new Set(broad), (i) => [i, FLOOR] as const), ...out];
  }
  return undefined;
}
