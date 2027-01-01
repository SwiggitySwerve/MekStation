/** The shape of a coast: a sea on one flank, so that both rows reach it. */
import { type IBattlefieldBoard, noiseField, spreadFrom } from '../board';
import {
  type IBattlefieldDraft,
  DRY,
  between,
  parts,
  pick,
  range,
  wetHexes,
} from '../draft';
import { sea } from '../water';
import { FLANKS } from './shapeTools';

/** A cliff has this many hexes at least. */
const CLIFF = 3;

/** Hexes of sea or of land, from those that `are`: only the largest piece. */
const largest = (
  board: IBattlefieldBoard,
  are: (i: number) => boolean,
): Set<number> =>
  new Set(parts(board, are).toSorted((x, y) => y.length - x.length)[0]);

/**
 * Where the sea lies: beyond a line toward one flank, bent by one to three
 * headlands and bays and roughened by noise. Each coast draws its own.
 */
function shore(draft: IBattlefieldDraft): (i: number) => boolean {
  const { board, random } = draft;
  const R = board.radius;
  const side = random.next() < 0.5 ? 1 : -1;
  const [du, dv] = pick(random, FLANKS);
  const line = between(random, 0.2, 0.5) * R;
  // Each pushes the sea in (a bay) or keeps it out (a headland).
  const bends = Array.from({ length: 1 + random.nextInt(3) }, () => ({
    at: between(random, -0.7, 0.7) * R,
    wide: between(random, 0.2, 0.5) * R,
    reach: (random.next() < 0.5 ? 1 : -1) * between(random, 0.15, 0.4) * R,
  }));
  const rough = between(random, 0.1, 0.25) * R;
  const noise = noiseField(board, random, Math.max(4, R * 0.5), 3);
  const out = range(board.count).map((i) => {
    const v = board.v[i]!;
    let far = side * (board.u[i]! * du + v * dv) - line + noise[i]! * rough;
    for (const { at, wide, reach } of bends) {
      const t = (v - at) / wide;
      if (t * t < 1) far += reach * (1 - t * t) * (1 - t * t);
    }
    return far;
  });
  // One sea and one body of land: no lake behind the shore, no island off it.
  const water = largest(board, (i) => out[i]! > 0);
  const land = largest(board, (i) => !water.has(i));
  return (i) => !land.has(i);
}

/**
 * Lays the sea on a flank. The land rises from the beach inland by up to
 * 1 + 4 x relief levels, and here and there a cliff, steep to the sea, stands
 * within 4 hexes of it.
 */
export function coast(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  sea(draft, shore(draft));
  const inland = spreadFrom(board, wetHexes(draft)).gap;
  const noise = noiseField(board, random, 5);
  const cliffs = noiseField(board, random, 5);
  const high = (i: number) =>
    draft.depth[i] === DRY &&
    cliffs[i]! > 0.75 - site.relief &&
    inland[i]! <= 4;
  // A cliff of one or two hexes would stand as a tower on the beach.
  const cliff = new Set(
    parts(board, high)
      .filter((part) => part.length >= CLIFF)
      .flat(),
  );
  for (let i = 0; i < board.count; i++) {
    if (draft.depth[i] !== DRY) continue;
    const gap = inland[i]!;
    const rise = Math.min(1 + site.relief * 4, (gap - 1) * 0.5);
    draft.height[i] = 0.6 + Math.max(0, rise * (0.7 + noise[i]! * 0.8));
    if (cliff.has(i)) {
      draft.height[i]! += 2 + site.relief * 2;
      // Steep to the sea, a slope on the land side.
      if (gap <= 2) draft.limit[i] = 3;
    }
  }
}
