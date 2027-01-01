/** How differently the ground treats the two sides, before any lane is opened. */
import type { IBattlefieldDraft } from './draft';

import { isClimb } from './pairs';

/**
 * The difference between the sides in mean level, in the share of hexes with
 * trees and in the share under water, each as a part of what is allowed (1.2
 * levels, 16 and 16 points), and of these the largest: above 1 is uneven. The
 * middle row and rows more than 3 behind the start rows are left out. A mountain
 * climb gives one side the height on purpose, so its level is not compared.
 */
export function uneven(draft: IBattlefieldDraft): number {
  const { board } = draft;
  const { north, south } = board.rows;
  const apart = (value: (i: number) => number) => {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < board.count; i++) {
      const r = board.r[i]!;
      if (r === 0 || r < north - 3 || r > south + 3) continue;
      sum += Math.sign(r) * value(i);
      count += 0.5;
    }
    return Math.abs(sum) / count;
  };
  return Math.max(
    isClimb(draft.site) ? 0 : apart((i) => draft.level[i]!) / 1.2,
    apart((i) => (draft.woods[i] ? 1 : 0)) / 0.16,
    apart((i) => (draft.depth[i]! > 0 ? 1 : 0)) / 0.16,
  );
}
