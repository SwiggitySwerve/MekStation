/** The shape of a mountain that one force holds and the other climbs. */
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { nearestTo, noiseField, ROW_HEIGHT } from '../board';
import { type IBattlefieldDraft, between, clamp, parts, range } from '../draft';
import { settle } from '../slopes';
import { CLIFF, fillHollows } from './shapeTools';

/** Levels the top stands over the foot for each row between the start rows. */
const RISE = 0.36;
/** And of a low climb, as a part of that. */
const LOW = 0.6;
/** Hexes from a spur to the gully beside it. */
const SPUR_TO_GULLY = 6.5;
/** A bump or a pit of fewer hexes than this is taken away. */
const ROCK = 4;

/** The levels from the foot of a climb to its top. */
const riseOf = ({ board, site }: IBattlefieldDraft): number => {
  const most = Math.round((board.rows.south - board.rows.north) * RISE);
  return site.climbHeight === 'low' ? Math.round(most * LOW) : most;
};

/** A spur, or with a `strength` below 0 a gully, that runs down from the crest. */
interface IFold {
  /** Where it leaves the crest. */
  readonly u: number;
  readonly strength: number;
  /** How far down it comes: 0 at the foot, 1 at the crest. */
  readonly end: number;
  /** Rows that its part of the crest stands farther down than the rest. */
  readonly ahead: number;
}

/** Spurs and gullies by turns, from one side of the board to the other. */
function foldsOf({ board, random }: IBattlefieldDraft): IFold[] {
  const folds: IFold[] = [];
  let sign = random.next() < 0.5 ? 1 : -1;
  for (
    let u = -board.halfWide - between(random, 0, SPUR_TO_GULLY);
    u < board.halfWide + 2 * SPUR_TO_GULLY;
    u += SPUR_TO_GULLY * between(random, 0.75, 1.45)
  ) {
    folds.push({
      u,
      strength: sign * between(random, 0.55, 1.2),
      end: between(random, 0, 0.4),
      ahead: between(random, -0.6, 2),
    });
    sign = -sign;
  }
  return folds;
}

/** Steps of 2 and 3 levels that make up a rise, at uneven distances from 0 to 1. */
function stepsOf({ random }: IBattlefieldDraft, rise: number) {
  const count = Math.ceil(rise / 3 + 0.5);
  const sizes = range(count).map((k) => Math.floor((rise + k) / count));
  for (let k = count - 1; k > 0; k--) {
    const other = random.nextInt(k + 1);
    [sizes[k], sizes[other]] = [sizes[other]!, sizes[k]!];
  }
  // The ground between two steps is narrow here and broad there.
  const widths = range(count + 1).map(
    (k) => between(random, 0.5, 1.6) * (k === 0 || k === count ? 0.4 : 1),
  );
  const all = widths.reduce((sum, width) => sum + width, 0);
  let at = 0;
  let level = 0;
  return sizes.map((size, k) => {
    at += widths[k]! / all;
    level += size;
    return { at, size, top: level };
  });
}

/**
 * Lays a mountain with its foot at the south start row and its top in the
 * north. Steps of 2 and 3 levels lie across the slope, and spurs and gullies
 * run down through them; a step is a cliff in one place and fades into an even
 * slope in another. Level shoulders stand out of spurs half way up. Each spur
 * begins at a peak of the crest, each gully at a saddle. The force on top starts
 * behind the crest on level ground. `generate.ts` turns the finished map round
 * where the top is to be in the south.
 */
export function mountainClimb(draft: IBattlefieldDraft): void {
  const { board, random, height, limit, ground } = draft;
  const { rows } = board;
  const rise = riseOf(draft);
  const crestRow = rows.north + 3;
  const climb = rows.south - crestRow;
  const folds = foldsOf(draft);
  const steps = stepsOf(draft, rise);
  const wander = noiseField(board, random, 9);
  const winding = noiseField(board, random, 5);
  const broken = noiseField(board, random, 2.5);
  const stepped = noiseField(board, random, 5);
  const high = noiseField(board, random, 4);

  /** How far up a hex lies: 0 at the foot, 1 at the crest. */
  const share = (i: number) => (rows.south - board.r[i]!) / climb;
  /** A value of the spur and the gully beside a hex, by how near each is. */
  const ofFolds = (i: number, of: (one: IFold) => number) => {
    const t = share(i);
    const u = board.u[i]! + wander[i]! * 4 * (1 - 0.5 * clamp(t, 0, 1));
    const k = Math.max(
      0,
      folds.findLastIndex((one) => one.u <= u),
    );
    const [a, b] = [folds[k]!, folds[k + 1]!];
    const part = clamp((u - a.u) / (b.u - a.u), 0, 1);
    return of(a) + (of(b) - of(a)) * part * part * (3 - 2 * part);
  };
  /** Above 0 on a spur, below 0 in a gully, by how strong it is there. */
  const folded = Float64Array.from(range(board.count), (i) =>
    ofFolds(
      i,
      ({ strength, end }) => strength * clamp((share(i) - end) / 0.25, 0, 1),
    ),
  );

  // On a short slope they come as far as they would be seen.
  const shift = Math.max(0.15, 3.4 / climb);
  /** How far up the slope a hex counts, spurs and gullies included. */
  const up = Float64Array.from(range(board.count), (i) => {
    const t = share(i);
    const room = clamp(t / 0.3, 0, 1) * clamp((1.05 - t) / 0.2, 0, 1);
    return (
      t +
      folded[i]! * shift * room +
      (winding[i]! * 1.6 + broken[i]! * 0.6) / climb
    );
  });
  /** The ground between two steps, and the slope the steps would be without them. */
  const marks = [0, ...steps.map(({ at }) => at), 1];
  const terrace = (x: number) =>
    steps.reduce((level, { at, top }) => (x >= at ? top : level), 0);
  const middles = [
    { at: 0, level: 0 },
    ...steps.slice(0, -1).map(({ top }, k) => ({
      at: (marks[k + 1]! + marks[k + 2]!) / 2,
      level: top,
    })),
    { at: 1, level: rise },
  ];
  const slope = (x: number) => {
    const k = clamp(
      middles.findLastIndex(({ at }) => at <= x),
      0,
      middles.length - 2,
    );
    const [a, b] = [middles[k]!, middles[k + 1]!];
    return (
      a.level +
      ((b.level - a.level) * clamp(x - a.at, 0, b.at - a.at)) / (b.at - a.at)
    );
  };

  // Shoulders: the level ground of a step, drawn out round a hex on a spur.
  const shoulders = board.halfWide > 15 ? 3 : 2;
  const level = new Float64Array(board.count);
  for (let n = 0; n < shoulders; n++) {
    const t = between(random, 0.4, 0.7);
    const row = Math.round(rows.south - t * climb);
    const at = range(board.count)
      .filter(
        (i) => board.r[i] === row && Math.abs(board.u[i]!) < board.halfWide - 2,
      )
      .toSorted(
        (a, b) => folded[b]! - level[b]! * 9 - (folded[a]! - level[a]! * 9),
      )[0]!;
    const k = clamp(
      middles.findLastIndex((one) => one.at <= up[at]!),
      1,
      middles.length - 2,
    );
    const size = between(random, 2.4, 3.4);
    for (let i = 0; i < board.count; i++) {
      const du = (board.u[i]! - board.u[at]!) / 1.3;
      const dv = board.v[i]! - board.v[at]!;
      const near = clamp(1.4 - Math.sqrt(du * du + dv * dv) / size, 0, 1);
      up[i]! += (middles[k]!.at - up[i]!) * near;
      level[i] = Math.max(level[i]!, near);
    }
  }

  const peak = new Set<number>();
  for (let i = 0; i < board.count; i++) {
    const t = share(i);
    // How far a step is a cliff here: not at all in many gullies.
    const cliff = clamp(
      0.72 +
        stepped[i]! * 1.5 +
        Math.min(0, folded[i]! + 0.2) * 0.9 +
        level[i]!,
      0,
      1,
    );
    const x = up[i]!;
    let at = slope(x) + (terrace(x) - slope(x)) * cliff;
    limit[i] = cliff > 0.6 ? CLIFF : cliff > 0.35 ? 2 : 1;
    const fromCrest =
      (t - 1) * climb + winding[i]! + ofFolds(i, ({ ahead }) => ahead);
    if (fromCrest > 2.2) {
      // The level ground behind the crest, where the force on top starts.
      at = rise + (high[i]! > 0.35 ? 1 : 0);
      limit[i] = 1;
    }
    const reach = fromCrest > 0 ? 3.4 : 5;
    const bump = 1 - (fromCrest * fromCrest) / (reach * reach);
    if (bump > 0) {
      const top = Math.max(0, folded[i]!) * Math.min(4, rise * 0.45) * bump;
      at += top + (Math.abs(fromCrest) < 1.3 ? 0.7 : 0);
      if (top > 1.4) {
        peak.add(i);
        limit[i] = Math.max(limit[i]!, 2);
      }
    }
    if (t < 0.02) {
      at = high[i]! > 0.4 ? 1 : 0;
      limit[i] = 1;
    }
    height[i] = at;
  }
  settle(draft);
  height.set(draft.level);
  clearBumps(board, height, 1);
  fillHollows(draft, nearestTo(board, 0, rows.south * ROW_HEIGHT));

  for (let i = 0; i < board.count; i++) {
    const t = share(i);
    if (t < 0.03 || t > 1.1) continue;
    // Bare rock and scree high up, in patches and under the cliffs.
    const steep = Math.max(
      ...board.near[i]!.map((n) => height[n]! - height[i]!),
    );
    if (peak.has(i) && height[i]! >= rise + 2)
      ground[i] = broken[i]! > -0.1 ? TerrainType.Rough : TerrainType.Clear;
    else if (
      high[i]! * 0.7 + broken[i]! * 0.5 + t * 0.9 + (steep >= 3 ? 0.25 : 0) >
      1.05
    )
      ground[i] = TerrainType.Rough;
    // Trees at the foot of a step hide a climber from the top.
    else if (steep >= 2 && high[i]! > t * 0.2 - 0.25)
      for (const n of [i, ...board.near[i]!])
        if (height[n]! <= height[i]! && !(n !== i && broken[n]! < 0))
          draft.grove.add(n);
  }
  draft.bare = (i) => clamp(share(i), 0, 1) * 0.1;
  draft.ridge = {
    across: false,
    crest: new Set(Array.from(peak).filter((i) => height[i]! >= rise + 2)),
    passes: new Set(),
    foot: [],
  };
}

/**
 * Takes away what stands out of its surroundings by `least` levels or more in
 * fewer than ROCK hexes, a level at a time from the highest down.
 */
function clearBumps(
  board: IBattlefieldDraft['board'],
  levels: IBattlefieldDraft['level'] | IBattlefieldDraft['height'],
  least: number,
): void {
  for (let level = Math.max(...levels); level > 0; level--)
    for (const bump of parts(board, (i) => levels[i]! >= level))
      if (
        bump.length < ROCK &&
        bump.every((i) =>
          board.near[i]!.every(
            (n) => bump.includes(n) || levels[n]! <= level - least,
          ),
        )
      )
        for (const i of bump) levels[i] = level - 1;
}

/** Takes away the small rocks that lanes cut off from the slope. */
export const clearRocks = ({ board, level }: IBattlefieldDraft): void =>
  clearBumps(board, level, 2);
