/**
 * The natural ground of a map: the shape of its landform, then water, whole
 * levels and cover.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IStartRows } from '@/types/battlefield/Battlefield';
import type { ISiteProfile, Landform } from '@/types/battlefield/SiteProfile';

import { cover } from './cover';
import { type IBattlefieldDraft, newDraft } from './draft';
import { lake } from './lake';
import { hills } from './shapes/hills';
import { plain } from './shapes/plain';
import { valley } from './shapes/valley';
import { settle } from './slopes';
import { isLake, isRiver, rivers } from './water';

/** The landforms that can be made. */
const SHAPES: Partial<Record<Landform, (draft: IBattlefieldDraft) => void>> = {
  plain,
  hills,
  valley,
};

/** Whether there is a shape for a landform, so that a map of it can be made. */
export const canMake = (landform: Landform): boolean =>
  SHAPES[landform] !== undefined;

/**
 * The ground of a site on a board of this radius. The same site, radius, start
 * rows and state of `random` give the same draft.
 *
 * @throws RangeError for a landform without a shape.
 */
export function makeGround(
  site: ISiteProfile,
  radius: number,
  random: SeededRandom,
  rows?: IStartRows,
): IBattlefieldDraft {
  const shape = SHAPES[site.landform];
  if (!shape) throw new RangeError(`No ground for landform ${site.landform}`);
  const draft = newDraft(site, radius, random, rows);
  shape(draft);
  // No height stays below 0.
  const lowest = Math.min(...draft.height);
  for (let i = 0; i < draft.board.count; i++)
    draft.height[i]! -= Math.min(0, lowest);
  if (isLake(site)) lake(draft);
  if (isRiver(site)) rivers(draft);
  else draft.rivers.length = 0;
  settle(draft);
  cover(draft);
  return draft;
}
