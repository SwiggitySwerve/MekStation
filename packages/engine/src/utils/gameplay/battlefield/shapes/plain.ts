/** The shape of a plain. */
import type { SiteClimate } from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { startRowOf } from '@/utils/gameplay/deployRows';

import { isGreat, nearestTo, noiseField } from '../board';
import { type IBattlefieldDraft, between, clamp, grows, pick } from '../draft';
import {
  ACROSS_THE_FIELD,
  FLANKS,
  SIDE_TO_SIDE,
  addNoise,
  bearing,
  course,
  oval,
  patch,
  raise,
} from './shapeTools';

/** A patch of about `share` of the board, round or oval, turned any way. */
function field(
  draft: IBattlefieldDraft,
  [u, v]: readonly [number, number],
  share: readonly [number, number],
  may: (i: number) => boolean = () => true,
): number[] {
  const { board, random } = draft;
  const count = Math.max(
    4,
    Math.round(board.count * between(random, share[0], share[1])),
  );
  const price = oval(
    board,
    [u, v],
    bearing(random),
    between(random, 1, 2.5),
    count,
  );
  const ragged = noiseField(board, random, 3);
  const from = nearestTo(board, u, v, may);
  return patch(board, from, count, (i) => price(i) + ragged[i]! * 0.4, may);
}

/** Any point of the board at most `reach` of the way from its middle to an edge. */
const spot = (draft: IBattlefieldDraft, reach: number) => {
  const wide = draft.board.halfWide * reach;
  const long = draft.board.halfLong * reach;
  return [
    between(draft.random, -wide, wide),
    between(draft.random, -long, long) * 0.8,
  ] as const;
};

/** A field of rough. */
function stones(draft: IBattlefieldDraft): void {
  for (const i of field(draft, spot(draft, 0.6), [0.04, 0.07]))
    draft.ground[i] = TerrainType.Rough;
}

/** The line of a stream across the plain, from edge to edge. */
const streamLine = (draft: IBattlefieldDraft): number[] =>
  course(
    draft,
    pick(draft.random, [...ACROSS_THE_FIELD, ...SIDE_TO_SIDE]),
    0.35,
  );

/**
 * Lowers these hexes a level under the ground they cross, not under the lowest
 * level of the plain.
 */
function sink(draft: IBattlefieldDraft, hexes: Iterable<number>): void {
  const { height } = draft;
  const lowest = Math.round(Math.min(...height));
  for (const i of hexes)
    height[i] = Math.max(lowest, Math.round(height[i]!) - 1);
}

/** How many hexes at each end of a stream bed break up. */
const FADE = 5;

/**
 * The bed of a dried stream: most of the way across the plain, one to three
 * hexes wide, broken up at both ends, a level down where the ground allows it,
 * with rough on many of the hexes beside it.
 */
function streamBed(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  const line = streamLine(draft);
  const part = line.slice(
    Math.round(between(random, 0.02, 0.15) * line.length),
    line.length - Math.round(between(random, 0.02, 0.15) * line.length),
  );
  const wide = noiseField(board, random, 4);
  const bed = new Set<number>();
  part.forEach((i, at) => {
    const toEnd = Math.min(at, part.length - 1 - at);
    if (toEnd < FADE && toEnd % 2 === 1) return;
    bed.add(i);
    if (toEnd < FADE) return;
    const extra = wide[i]! > 0.2 ? 2 : wide[i]! > -0.2 ? 1 : 0;
    board.near[i]!.filter((n) => !part.includes(n))
      .toSorted((x, y) => wide[y]! - wide[x]!)
      .slice(0, extra)
      .forEach((n) => bed.add(n));
  });
  sink(draft, bed);
  for (const i of bed) draft.bed[i] = 1;
  const banks = new Set(
    Array.from(bed).flatMap((i) => board.near[i]!.filter((n) => !bed.has(n))),
  );
  for (const i of banks)
    if (random.next() < 0.45) draft.ground[i] = TerrainType.Rough;
}

/** A short shallow dip with rough in it: no sand. */
function gully(draft: IBattlefieldDraft): void {
  const { random } = draft;
  const line = streamLine(draft);
  const long = Math.round(line.length * between(random, 0.3, 0.55));
  const from = random.nextInt(line.length - long + 1);
  const part = line.slice(from, from + long);
  sink(draft, part);
  for (const i of part)
    if (random.next() < 0.6) draft.ground[i] = TerrainType.Rough;
}

/**
 * A broken rise about a point of the plain: short or long, straight or bent, in
 * one piece or two that stand apart, two or three hexes wide in places. It
 * takes no hex on a start row, behind one or just before.
 */
function rise(
  draft: IBattlefieldDraft,
  [u, v]: readonly [number, number],
): void {
  const { board, random } = draft;
  const R = board.halfWide;
  const open = (i: number) =>
    Math.abs(board.r[i]!) < startRowOf('player', board.size) - 1;
  const [du, dv] = pick(random, FLANKS);
  // Near the middle row, so that the start rows cut little off it.
  const middle = clamp(v, -1.5, 1.5);
  const long = Math.round(R * between(random, 0.6, 2.7));
  // Most bent rises bow by a few hexes, the rest are straight.
  const bow =
    random.next() < 0.4
      ? 0
      : (random.next() < 0.5 ? 1 : -1) *
        clamp(long * between(random, 0.35, 0.6), 5, 8);
  // Two pieces stand with a gap in the middle and one of them set off.
  const two = long >= R && random.next() < 0.4;
  const aside = (random.next() < 0.5 ? 1 : -1) * between(random, 2, 4);
  const every = 4 + random.nextInt(3);
  const offset = random.nextInt(every);
  const wide = noiseField(board, random, 4);
  const line = new Set<number>();
  const gaps = new Set<number>();
  for (let step = 0; step < long; step++) {
    const along = step - (long - 1) / 2;
    const share = (2 * along) / long;
    const off = bow * (share * share - 1 / 3) + (two && along > 0 ? aside : 0);
    const i = nearestTo(
      board,
      u + du * along - dv * off,
      middle + dv * along + du * off,
    );
    const gap = (step + offset) % every === 0 || (two && Math.abs(along) < 2);
    if (gap) gaps.add(i);
    else if (open(i)) line.add(i);
  }
  for (const i of Array.from(line)) {
    if (wide[i]! <= 0.25) continue;
    const beside = board.near[i]!.filter(
      (n) => open(n) && !gaps.has(n) && !line.has(n),
    ).toSorted((x, y) => wide[y]! - wide[x]!);
    beside.slice(0, wide[i]! > 0.55 ? 2 : 1).forEach((n) => line.add(n));
  }
  raise(
    draft,
    Array.from(line).filter((i) => !gaps.has(i)),
  );
}

/** How often a plain where nothing grows has a rise for its grove. */
const BARE_RISE = 0.5;

/** The climates whose dried streams lie as a bed of sand and stones. */
const STREAM_BEDS: ReadonlySet<SiteClimate> = new Set([
  'desert',
  'dry',
  'scorched',
  'toxic',
]);

/**
 * Gives a dry plain something to fight over: a grove in the middle third of the
 * map, and one of a broken rise, the trace of a stream or a field of rough.
 * Where nothing grows, some plains have a broken rise for the grove and some
 * stay open. A stream leaves a bed where the climate is dry and a gully
 * elsewhere; ground without air never had one. With `isBroken` the plain has its
 * rise or stream: it gets a grove and rough only. Returns whether it has one now.
 */
function features(draft: IBattlefieldDraft, isBroken: boolean): boolean {
  const { board, random, site } = draft;
  const band = Math.min(
    Math.floor(board.halfLong / 3),
    startRowOf('player', board.size) - 1,
  );
  const at = [
    between(random, -0.95, 0.95) * board.halfWide,
    between(random, -0.5, 0.5) * band,
  ] as const;
  const bare = !grows(site) && !isBroken && random.next() < BARE_RISE;
  if (grows(site)) {
    const inBand = (i: number) => Math.abs(board.r[i]!) <= band;
    for (const i of field(draft, at, [0.03, 0.055], inBand)) draft.grove.add(i);
  } else if (bare) rise(draft, [at[0] * 0.6, at[1]]);
  const stream = STREAM_BEDS.has(site.climate) ? streamBed : gully;
  const feature = isBroken
    ? stones
    : pick(random, [
        // One rise is enough for a plain.
        ...(bare ? [] : [(of: IBattlefieldDraft) => rise(of, spot(of, 0.4))]),
        stones,
        ...(site.airless ? [] : [stream]),
      ]);
  feature(draft);
  return isBroken || bare || feature !== stones;
}

/**
 * Lays broad, shallow noise on the flat ground; a dry plain gets features, and
 * twice as many where it is about twice as long as wide or a great board.
 */
export function plain(draft: IBattlefieldDraft): void {
  addNoise(draft, 6, 0.5 + draft.site.relief);
  const { board } = draft;
  if (draft.site.water !== 'none') return;
  const times = isGreat(board)
    ? 2
    : Math.max(1, Math.round(board.halfLong / board.halfWide));
  let isBroken = false;
  for (let n = 0; n < times; n++) isBroken = features(draft, isBroken);
}
