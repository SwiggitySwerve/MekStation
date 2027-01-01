/**
 * Mountains: one range between the two sides, with a cliff on one side, a slope
 * on the other and passes cut through it. It is a wall from flank to flank or,
 * on the larger boards, a spur from one flank that leaves the far side open. A
 * walking 'Mech gets across through the passes and the open end only.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IGuaranteeFault } from '@/types/battlefield/Battlefield';

import {
  type IBattlefieldBoard,
  cheapestWay,
  noiseField,
  spreadFrom,
  rowBeside,
} from '../board';
import {
  type IBattlefieldDraft,
  type IRidge,
  DRY,
  between,
  clamp,
  parts,
  pick,
  range,
  rangeOf,
} from '../draft';
import { bankOf, smooth } from '../slopes';
import { type Direction, addHills, addNoise, course } from './shapeTools';

/** Half the width, at least, in which the range keeps away from the start rows. */
const CLEAR_OF_FORCES = 9;
/** How many of the ranges on the larger boards are spurs. */
const SPURS = 0.36;
/** Pass widths in hexes, each as often as it is listed. */
const PASS_WIDTHS = [3, 4, 4, 5, 5, 5] as const;

/** Flank to flank, turned by at most 15 degrees: the range parts the sides. */
const RANGE_WAYS: readonly Direction[] = [
  [1, 0],
  [0.966, 0.259],
  [0.966, -0.259],
];

/**
 * Where the passes of a wall are wanted, west to east, as parts of the radius:
 * one anywhere in the middle half on the smallest board, else two or three at
 * places that do not mirror each other.
 */
function wallPlaces(random: SeededRandom, R: number): number[] {
  if (R <= 8) return [between(random, -0.35, 0.35)];
  const three = R > 12 && random.next() < 0.7;
  for (;;) {
    const west = three
      ? between(random, -0.68, -0.5)
      : between(random, -0.55, -0.2);
    const east = three
      ? between(random, 0.5, 0.68)
      : between(random, 0.2, 0.55);
    // Far enough apart that crest stands between them, and no mirror images.
    if (east - west < 0.75 || Math.abs(west + east) < (three ? 0.08 : 0.2))
      continue;
    return three ? [west, between(random, -0.12, 0.12), east] : [west, east];
  }
}

/**
 * Lays one range between the sides: a crest three hexes wide, a cliff on one
 * side, a slope on the other, foothills below both and passes through it, each
 * three to five hexes wide. A spur ends a quarter to a third of the way before
 * one flank and has one pass. A pass is flat over the crest and then falls one
 * level for each hex.
 */
export function mountains(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const R = board.radius;
  const small = R <= 8;
  const spur = !small && random.next() < SPURS;
  // The crest is three hexes wide and the rows start at 5: clear of the middle
  // two thirds of each row, the ends may be reached.
  const clear = Math.max(CLEAR_OF_FORCES, ((R - 2.5) * 2) / 3 + 1);
  const line = course(
    draft,
    pick(random, RANGE_WAYS),
    small ? 0.2 : 0.3,
    undefined,
    (i) => Math.abs(board.u[i]!) > clear || Math.abs(board.r[i]!) <= 3,
  );
  // The flank a spur leaves open, and where it ends.
  const openSide = random.next() < 0.5 ? 1 : -1;
  const end = spur ? R * between(random, 0.34, 0.42) : Infinity;
  const open = (i: number) => openSide * board.u[i]! > end;
  const laid = line.filter((i) => !open(i));
  const { gap, owner } = spreadFrom(board, laid);
  const top = (small ? 5 : 6) + site.relief * (small ? 1 : 3);
  const saddle = Math.round(top * 0.15);

  // The two sides of the line: what a flood from the north edge reaches, and not.
  const onLine = new Set(line);
  const north = range(board.count).filter(
    (i) => board.r[i] === -R && !onLine.has(i),
  );
  const far = new Uint8Array(board.count);
  for (const i of north) far[i] = 1;
  for (const i of north)
    for (const n of board.near[i]!)
      if (!far[n] && !onLine.has(n)) {
        far[n] = 1;
        north.push(n);
      }
  const steep = random.nextInt(2);
  const isSteep = (i: number) => !onLine.has(i) && far[i] === steep;

  // Passes, or the one pass through the closed part of a spur.
  const places = spur
    ? [openSide * between(random, -0.35, -0.1)]
    : wallPlaces(random, R);
  const wander = noiseField(board, random, 3);
  const carved = new Set<number>();
  for (const place of places) {
    const want = place * R;
    const at = clamp(
      laid.reduce(
        (best, i, k) =>
          Math.abs(board.u[i]! - want) < Math.abs(board.u[laid[best]!]! - want)
            ? k
            : best,
        0,
      ),
      2,
      laid.length - 3,
    );
    const width = pick(random, PASS_WIDTHS);
    const mid = board.u[laid[at]!]!;
    // A way down each side of the range, with the hexes beside it.
    for (const side of [0, 1]) {
      const way = cheapestWay(
        board,
        [laid[at]!],
        (i) => gap[i] === 6 && far[i] === side && !onLine.has(i),
        (_, to) =>
          onLine.has(to) || far[to] !== side
            ? 50
            : 1 + (1 + wander[to]!) * 0.25,
      );
      const cells = new Set((way ?? []).flatMap((i) => [i, ...board.near[i]!]));
      // Four wide takes one more line of hexes to one side, five to both.
      const beside = Array.from(cells).flatMap((i) =>
        board.near[i]!.filter(
          (n) => width === 5 || (width === 4 && board.u[n]! > mid + 1),
        ),
      );
      for (const i of [...cells, ...beside]) carved.add(i);
    }
  }

  // Foothills below the range, then the range.
  addHills(draft, small ? 2 : R <= 12 ? 4 : 10, top * 0.35, small ? 2.5 : 3.5);
  addNoise(draft, 5, 0.7);
  const peaks = noiseField(board, random, 4);
  const jag = noiseField(board, random, 2.5);
  const fall = between(random, 1.1, 1.5);
  const crest = new Set<number>();
  for (let i = 0; i < board.count; i++) {
    // A spur sinks over its last hexes and ends in a nose of foothills.
    const past = openSide * board.u[i]! - end;
    const sunk = spur ? clamp((past + 4) / 4, 0, 1) * 0.25 : 0;
    const high =
      top * (0.85 + 0.3 * clamp(peaks[laid[owner[i]!]!]!, -1, 1)) * (1 - sunk);
    if (open(i)) {
      draft.height[i] = Math.max(
        draft.height[i]!,
        high * 0.6 - gap[i]! * fall + jag[i]! * 0.7,
      );
      draft.limit[i] = 2;
      continue;
    }
    if (gap[i]! <= 1) {
      crest.add(i);
      draft.height[i] = Math.max(
        saddle + 4,
        high + (gap[i] === 0 ? 0.4 : 0) + jag[i]! * 0.7,
      );
      draft.limit[i] = 4;
      continue;
    }
    const slope = isSteep(i)
      ? high * 0.45 - (gap[i]! - 2) * fall
      : high - 0.8 - (gap[i]! - 1) * fall;
    draft.height[i] = Math.max(draft.height[i]!, slope + jag[i]! * 0.7);
    draft.limit[i] = 2;
  }
  // A stub of crest left between two passes reads as noise: it joins them.
  const standing = (i: number) => crest.has(i) && !carved.has(i);
  for (const stub of parts(board, standing))
    if (stub.length < (small ? 3 : 5)) for (const i of stub) carved.add(i);
  // The floor of a pass: flat over the crest, then one level down for each hex.
  for (const i of carved) {
    const floor = saddle - Math.max(0, gap[i]! - 1);
    draft.height[i] = Math.max(
      Math.min(gap[i]! <= 1 ? saddle : draft.height[i]!, floor),
      0,
    );
    draft.limit[i] = 1;
    crest.delete(i);
  }
  // The open end of a spur counts as a pass.
  const passes = new Set([...carved, ...range(board.count).filter(open)]);
  draft.ridge = {
    across: true,
    spur,
    crest,
    passes,
    foot: range(board.count).filter(
      (i) => gap[i] === 2 && isSteep(i) && !passes.has(i),
    ),
  };
}

/** The hexes on the side of the range that has the cliff, passes aside. */
function cliffSide(board: IBattlefieldBoard, ridge: IRidge): Set<number> {
  const { crest, passes } = ridge;
  const foot = new Set(ridge.foot);
  return new Set(
    parts(board, (i) => !crest.has(i) && !passes.has(i))
      .filter((side) => side.some((i) => foot.has(i)))
      .flat(),
  );
}

/**
 * On the finished levels of a range, makes the two sides of the crest what they
 * are. On
 * the gentle side no crest hex stands more than two levels above a hex beside
 * it, so a 'Mech climbs up. At the foot of the cliff each dry hex lies at least
 * three levels below the crest beside it. Neither goes below water beside it.
 */
export function closeRange(draft: IBattlefieldDraft): void {
  const { board, level } = draft;
  const ridge = rangeOf(draft);
  if (!ridge) return;
  const steep = cliffSide(board, ridge);
  for (const i of ridge.crest) {
    let low = Infinity;
    for (const n of board.near[i]!)
      if (!ridge.crest.has(n) && !ridge.passes.has(n) && !steep.has(n))
        low = Math.min(low, level[n]!);
    level[i] = Math.max(bankOf(draft, i), Math.min(level[i]!, low + 2));
  }
  // Smoothing may lower the crest, and then a foot is too high again.
  for (let lowered = true; lowered; ) {
    lowered = false;
    smooth(draft);
    for (const i of ridge.foot) {
      if (draft.depth[i] !== DRY) continue;
      let low = Infinity;
      for (const n of board.near[i]!)
        if (ridge.crest.has(n)) low = Math.min(low, level[n]!);
      const most = Math.max(bankOf(draft, i), low - 3);
      if (level[i]! <= most) continue;
      level[i] = most;
      lowered = true;
    }
  }
}

/**
 * The guarantee `ridge`: with the passes shut, no walking 'Mech gets from one
 * edge to the other. Asked of the levels alone, two a step at most.
 */
export function ridgeFaults(
  draft: IBattlefieldDraft,
): readonly IGuaranteeFault[] {
  const { board, level } = draft;
  const ridge = rangeOf(draft);
  if (!ridge) return [];
  const shut = ridge.passes;
  const seen = new Set(
    range(board.count).filter(
      (i) => board.r[i] === -board.radius && !shut.has(i),
    ),
  );
  for (const i of seen)
    for (const n of board.near[i]!)
      if (!shut.has(n) && Math.abs(level[n]! - level[i]!) <= 2) seen.add(n);
  return Array.from(seen).some((i) => board.r[i] === board.radius)
    ? [
        {
          guarantee: 'ridge',
          text: 'The range can be crossed outside its passes.',
        },
      ]
    : [];
}

/**
 * Where a mountain lake may lie: at the foot of the gentle slope, three to six
 * hexes from the crest, off the passes and off the side of the cliff. Up to
 * radius 8 it lies two hexes from the crest or more, and never behind a start
 * row: in front of the rows, or on one at a flank, where it is of use to the
 * battle.
 */
export function tarns(board: IBattlefieldBoard, ridge: IRidge): number[] {
  const steep = cliffSide(board, ridge);
  const { gap } = spreadFrom(board, Array.from(ridge.crest));
  const small = board.radius <= 8;
  return range(board.count).filter(
    (i) =>
      gap[i]! >= (small ? 2 : 3) &&
      gap[i]! <= 6 &&
      !ridge.passes.has(i) &&
      !steep.has(i) &&
      (!small ||
        Math.abs(board.r[i]!) < rowBeside(board, i) ||
        (Math.abs(board.r[i]!) === rowBeside(board, i) &&
          Math.abs(board.u[i]!) > board.radius * 0.45)),
  );
}
