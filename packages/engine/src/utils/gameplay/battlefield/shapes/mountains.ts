/**
 * Mountains: one range from flank to flank between the two sides, with a cliff
 * on one side, a slope on the other and passes cut through it. A walking 'Mech
 * gets across through the passes only.
 */
import type { IGuaranteeFault } from '@/types/battlefield/Battlefield';

import {
  type IBattlefieldBoard,
  cheapestWay,
  noiseField,
  spreadFrom,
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
} from '../draft';
import { bankOf, smooth } from '../slopes';
import { type Direction, addHills, addNoise, course } from './shapeTools';

/** Half the width in which the range keeps away from the start rows. */
const CLEAR_OF_FORCES = 9;

/** Flank to flank, turned by at most 15 degrees: the range parts the sides. */
const RANGE_WAYS: readonly Direction[] = [
  [1, 0],
  [0.966, 0.259],
  [0.966, -0.259],
];

/**
 * Lays one range from edge to edge between the sides: a crest three hexes wide,
 * a cliff on one side, a slope on the other, foothills below both and passes
 * through it, one on the smallest board, two or three on the larger ones. A
 * pass is flat over the crest and then falls one level for each hex.
 */
export function mountains(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const R = board.radius;
  const small = R <= 8;
  // Clear of both forces: the crest is three hexes wide and the rows start at 5.
  const line = course(
    draft,
    pick(random, RANGE_WAYS),
    small ? 0.12 : 0.18,
    undefined,
    (i) =>
      Math.abs(board.u[i]!) > CLEAR_OF_FORCES || Math.abs(board.r[i]!) <= 2,
  );
  const { gap, owner } = spreadFrom(board, line);
  const top = (small ? 5 : 6) + site.relief * (small ? 1 : 3);
  const saddle = Math.round(top * 0.45);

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

  // Passes, spread along the part of the crest where the battle is.
  const middle = line.reduce(
    (best, i, at) =>
      Math.abs(board.u[i]!) < Math.abs(board.u[line[best]!]!) ? at : best,
    0,
  );
  const places = small
    ? [0]
    : R <= 12 || random.next() < 0.5
      ? [-0.42, 0.42]
      : [-0.6, 0, 0.6];
  const wander = noiseField(board, random, 3);
  const passes = new Set<number>();
  for (const place of places) {
    const at = clamp(
      middle + Math.round(place * R) + random.nextInt(3) - 1,
      2,
      line.length - 3,
    );
    // A way down each side of the range, with the hexes beside it.
    for (const side of [0, 1]) {
      const way = cheapestWay(
        board,
        [line[at]!],
        (i) => gap[i] === 6 && far[i] === side && !onLine.has(i),
        (_, to) =>
          onLine.has(to) || far[to] !== side ? 50 : 1 + (1 + wander[to]!) * 0.7,
      );
      for (const i of way ?? []) {
        passes.add(i);
        for (const n of board.near[i]!) passes.add(n);
      }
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
    const high = top * (0.85 + 0.3 * clamp(peaks[line[owner[i]!]!]!, -1, 1));
    if (gap[i]! <= 1) {
      crest.add(i);
      draft.height[i] = Math.max(
        saddle + 3,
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
  // The floor of a pass: flat over the crest, then one level down for each hex.
  for (const i of passes) {
    const floor = saddle - Math.max(0, gap[i]! - 1);
    draft.height[i] = Math.max(
      Math.min(gap[i]! <= 1 ? saddle : draft.height[i]!, floor),
      0,
    );
    draft.limit[i] = 1;
    crest.delete(i);
  }
  draft.ridge = {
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
 * On the finished levels, makes the two sides of the crest what they are. On
 * the gentle side no crest hex stands more than two levels above a hex beside
 * it, so a 'Mech climbs up. At the foot of the cliff each dry hex lies at least
 * three levels below the crest beside it. Neither goes below water beside it.
 */
export function closeRange(draft: IBattlefieldDraft): void {
  const { board, level, ridge } = draft;
  if (!ridge) return;
  const steep = cliffSide(board, ridge);
  for (const i of ridge.crest) {
    let low = Infinity;
    for (const n of board.near[i]!)
      if (!ridge.crest.has(n) && !ridge.passes.has(n) && !steep.has(n))
        low = Math.min(low, level[n]!);
    level[i] = Math.max(bankOf(draft, i), Math.min(level[i]!, low + 2));
  }
  for (const i of ridge.foot) {
    if (draft.depth[i] !== DRY) continue;
    let low = Infinity;
    for (const n of board.near[i]!)
      if (ridge.crest.has(n)) low = Math.min(low, level[n]!);
    level[i] = Math.max(bankOf(draft, i), Math.min(level[i]!, low - 3));
  }
  smooth(draft);
}

/**
 * The guarantee `ridge`: with the passes shut, no walking 'Mech gets from one
 * edge to the other. Asked of the levels alone, two a step at most.
 */
export function ridgeFaults({
  board,
  level,
  ridge,
}: IBattlefieldDraft): readonly IGuaranteeFault[] {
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
 * hexes from the crest, off the passes and off the side of the cliff.
 */
export function tarns(board: IBattlefieldBoard, ridge: IRidge): number[] {
  const steep = cliffSide(board, ridge);
  const { gap } = spreadFrom(board, Array.from(ridge.crest));
  return range(board.count).filter(
    (i) =>
      gap[i]! >= 3 && gap[i]! <= 6 && !ridge.passes.has(i) && !steep.has(i),
  );
}
