/**
 * The lake of a map: one body of still water at one level, of any size from a
 * pond to a fifth of the board, round or long, at times with an island or as two
 * pools joined by a ford.
 */
import { startRowOf } from '@/utils/gameplay/deployRows';

import {
  cheapestWay,
  hexGap,
  nearestTo,
  noiseField,
  spreadFrom,
} from './board';
import {
  type IBattlefieldDraft,
  DRY,
  between,
  grows,
  isFrozen,
  isStart,
  parts,
  pick,
  range,
  rangeOf,
  wetHexes,
} from './draft';
import { tarns } from './shapes/mountains';
import {
  ACROSS_THE_FIELD,
  bearing,
  brokenRise,
  oval,
  patch,
  patchRadius,
} from './shapes/shapeTools';
import { ford, gradeBottom } from './water';

/** A lake of fewer hexes than this is 2 deep at most. */
const DEEP_FROM = 40;
/** A lake of this many hexes or more may have an island or be two pools. */
const VARIED_FROM = 24;

/**
 * Which hexes may be under the lake: none next to the middle of the map and no
 * more than a third of a start row. A frozen lake keeps between the rows, so
 * that no start hex lies on its ice: there is room there on every board.
 * `inside` says whether a pool may start at a hex, between the rows; `may` is
 * asked as each hex joins, and counts those on a start row. `allowed` narrows
 * the lake to some hexes.
 */
function shoreRules(
  draft: IBattlefieldDraft,
  allowed?: (i: number) => boolean,
) {
  const { board } = draft;
  const narrowed = allowed !== undefined;
  const row = startRowOf('player', board.size);
  const middle = nearestTo(board, 0, 0);
  const left = [1, -1].map((side) =>
    Math.floor(
      range(board.count).filter((i) => isStart(board, i, side)).length / 3,
    ),
  );
  const offMiddle = (i: number) =>
    hexGap(board, i, middle) >= 2 && (allowed?.(i) ?? true);
  return {
    // A narrowed lake may also start behind a row: its ground can lie there.
    inside: (i: number) =>
      (narrowed || Math.abs(board.r[i]!) < row) && offMiddle(i),
    may: (i: number) => {
      if (!offMiddle(i)) return false;
      if (isFrozen(draft.site)) return Math.abs(board.r[i]!) < row;
      if (Math.abs(board.r[i]!) !== row) return true;
      const side = board.r[i]! > 0 ? 0 : 1;
      if (left[side]! === 0) return false;
      left[side]!--;
      return true;
    },
  };
}

/**
 * A lake at the foot of a range has this many hexes at most. It is 0.6 as large
 * as another lake, and 0.4 as large up to radius 8, where the foot of the slope
 * is also where a side starts.
 */
const TARN_HEXES = 36;

/** A hex for the middle of a lake at the foot of a range, if there is one. */
function tarnCentre(
  { board, random }: IBattlefieldDraft,
  tarn: readonly number[],
): readonly [number, number] | undefined {
  // Not in a pocket too small to hold a lake.
  const open = new Set(tarn);
  const roomy = new Set(
    parts(board, (i) => open.has(i))
      .filter((part) => part.length >= (board.radius <= 8 ? 5 : 12))
      .flat(),
  );
  const near = tarn.filter(
    (i) =>
      roomy.has(i) &&
      Math.abs(board.u[i]!) < 0.7 * board.radius &&
      !isStart(board, i) &&
      !board.onEdge[i],
  );
  if (near.length === 0) return undefined;
  const at = pick(random, near);
  return [board.u[at]!, board.v[at]!];
}

/**
 * The hexes of the lake: one pool, or two with a short ford between them,
 * around `middle` or around a point off the middle of the field.
 */
function body(
  draft: IBattlefieldDraft,
  count: number,
  { inside, may }: ReturnType<typeof shoreRules>,
  middle?: readonly [number, number],
): Set<number> {
  const { board, random } = draft;
  const centre =
    middle ??
    ([
      (random.next() < 0.5 ? 1 : -1) *
        between(random, 0.35, 0.65) *
        board.halfWide,
      between(random, -0.2, 0.2) * board.halfLong,
    ] as const);
  const axis = bearing(random);
  const stretch = between(random, 1, 3.5);
  const twin = count >= VARIED_FROM && random.next() < 0.2;
  // Bays and points: noise on the price of each hex.
  const shore = noiseField(board, random, 3);
  // A frozen lake may not reach the start rows. The three rows before each cost
  // more, more or less by the noise, so that its shore does not run along them.
  const row = startRowOf('player', board.size);
  const nearRow = (i: number) =>
    isFrozen(draft.site)
      ? Math.max(0, Math.abs(board.r[i]!) - (row - 4) + shore[i]! * 3) * 0.7
      : 0;
  const pool = (
    at: readonly [number, number],
    size: number,
    long: number,
    open: (i: number) => boolean,
  ) => {
    const price = oval(board, at, axis, long, size);
    const from = nearestTo(board, at[0], at[1], (i) => open(i) && inside(i));
    return patch(
      board,
      from,
      size,
      (i) => price(i) + shore[i]! * 0.6 + nearRow(i),
      (i) => open(i) && may(i),
    );
  };
  if (!twin) return new Set(pool(centre, count, stretch, () => true));

  const first = new Set(pool(centre, Math.round(count * 0.6), 1.3, () => true));
  // The second pool keeps a hex of land to the first, toward the middle row.
  const apart = patchRadius(count) * 1.7;
  const way = axis[1] * centre[1] > 0 ? -1 : 1;
  const second = pool(
    [centre[0] + way * axis[0] * apart, centre[1] + way * axis[1] * apart],
    count - first.size,
    1.3,
    (i) => !first.has(i) && !board.near[i]!.some((n) => first.has(n)),
  );
  const joined = new Set(second);
  const channel = cheapestWay(
    board,
    Array.from(first),
    (i) => joined.has(i),
    (_, to) => (first.has(to) || joined.has(to) ? 1 : 2),
  );
  // Too far apart, or the way runs where no water may be: one pool only.
  const link = channel?.filter((i) => !first.has(i) && !joined.has(i));
  if (!link || link.length > 3 || !link.every(may)) return first;
  for (const i of link) draft.fords.add(i);
  return new Set([...first, ...link, ...joined]);
}

/**
 * Fills the holes in a lake: dry ground that does not reach the board's edge,
 * unless water may not lie on some of it.
 */
function fillHoles(
  { board }: IBattlefieldDraft,
  water: Set<number>,
  may: (i: number) => boolean,
): void {
  for (const dry of parts(board, (i) => !water.has(i)))
    if (!dry.some((i) => board.onEdge[i]) && dry.every(may))
      for (const i of dry) water.add(i);
}

/** Leaves one to three hexes of a lake dry, with water all round them. */
function island(draft: IBattlefieldDraft, water: Set<number>): void {
  const { board, random } = draft;
  const inner = (i: number) =>
    !board.onEdge[i] &&
    water.has(i) &&
    !draft.fords.has(i) &&
    board.near[i]!.every((n) => water.has(n) && !draft.fords.has(n));
  const open = Array.from(water).filter(inner);
  if (open.length === 0) return;
  const at = pick(random, open);
  const dry = [at, ...board.near[at]!.filter(inner)].slice(
    0,
    1 + random.nextInt(3),
  );
  for (const i of dry) {
    water.delete(i);
    draft.islands.add(i);
  }
}

/** How often a dry way between the starts gets woods or a rise across it. */
const SPUR = 0.45;
const RISE = 0.4;

/**
 * Cuts the straight way between the starts where the lake lies to a side of it:
 * on most such maps with a wooded spur or a broken rise, on the rest not. The
 * way is the middle third of the rows, a fifth of the half width to each side.
 */
function screen(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  const rows = Math.floor(board.halfLong / 3);
  const onTheWay = (i: number) =>
    Math.abs(board.r[i]!) <= rows &&
    Math.abs(board.u[i]!) <= Math.floor(board.halfWide / 5);
  if (wetHexes(draft).some(onTheWay)) return;
  const choice = random.next();
  if (choice >= SPUR + RISE) return;
  const at = [
    between(random, -0.15, 0.15) * board.halfWide,
    between(random, -0.6, 0.6) * rows,
  ] as const;
  const dry = (i: number) =>
    Math.abs(board.r[i]!) <= rows &&
    draft.depth[i] === DRY &&
    board.near[i]!.every((n) => draft.depth[n] === DRY);
  if (choice < SPUR && grows(draft.site)) {
    const count = Math.round(board.count * 0.04);
    const price = oval(board, at, pick(random, ACROSS_THE_FIELD), 2.5, count);
    const from = nearestTo(board, at[0], at[1], dry);
    for (const i of patch(board, from, count, price, dry)) draft.grove.add(i);
  } else brokenRise(draft, at, dry);
}

/**
 * Lays the lake. It has one level, a level under the lower quarter of the ground
 * it covers and not below 0. It is 1 deep at its shores and deeper away from
 * them: up to 2, or up to 3 in some of the larger ones. On one side lies a
 * shelf that stays 1 deep. Beside a range it is smaller, lies at the foot of
 * the gentle slope and gets no spur or rise: the range is what cuts the way.
 */
export function lake(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  let count = Math.round(board.count * between(random, 0.05, 0.18));
  const ridge = rangeOf(draft);
  const tarn = ridge && tarns(board, ridge);
  const open = new Set(tarn);
  const rules = shoreRules(draft, tarn && ((i) => open.has(i)));
  let middle: readonly [number, number] | undefined;
  if (tarn) {
    const part = board.radius <= 8 ? 0.4 : 0.6;
    count = Math.min(TARN_HEXES, Math.round(count * part));
    middle = tarnCentre(draft, tarn);
    if (!middle) return;
  }
  const water = body(draft, Math.max(5, count), rules, middle);
  fillHoles(draft, water, rules.may);
  const heights = Array.from(water, (i) => draft.height[i]!).toSorted(
    (x, y) => x - y,
  );
  const level = Math.max(
    0,
    Math.round(heights[Math.floor(heights.length / 4)]!) - 1,
  );
  if (water.size >= VARIED_FROM && random.next() < 0.3) island(draft, water);

  const deepest = water.size >= DEEP_FROM && random.next() < 0.75 ? 3 : 2;
  const { gap } = spreadFrom(
    board,
    range(board.count).filter((i) => !water.has(i)),
  );
  // The shelf: the part of the lake farthest to one side.
  const [su, sv] = bearing(random);
  const along = (i: number) => board.u[i]! * su + board.v[i]! * sv;
  const spots = Array.from(water, along).toSorted((x, y) => x - y);
  const shelfFrom = spots[Math.floor(spots.length * 0.75)]!;
  for (const i of water) {
    draft.height[i] = level;
    draft.limit[i] = 1;
    draft.depth[i] = along(i) > shelfFrom ? 1 : Math.min(gap[i]!, deepest);
  }
  for (const i of draft.islands) {
    draft.height[i] = level;
    draft.limit[i] = 1;
  }
  gradeBottom(draft, Array.from(water));
  const channel = Array.from(draft.fords);
  if (channel.length > 0) ford(draft, channel);
  if (!ridge) screen(draft);
}
