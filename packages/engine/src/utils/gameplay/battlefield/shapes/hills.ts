/** The shape of hill country. */
import type { IBattlefieldDraft } from '../draft';

import { addHills, addNoise, steepParts } from './shapeTools';

/**
 * Raises 4, 8 or 14 hills by the size of the board, in pairs on opposite sides
 * of the middle, adds noise and lets patches be two levels steep.
 */
export function hills(draft: IBattlefieldDraft): void {
  const { board, site } = draft;
  addHills(
    draft,
    board.sizeClass <= 8 ? 4 : board.sizeClass <= 12 ? 8 : 14,
    2 + site.relief * 3.5,
    board.sizeClass <= 8 ? 3.5 : 4.5,
  );
  addNoise(draft, 5, 0.6);
  steepParts(draft, 2, 0.35);
}
