/**
 * The natural ground of a map: the shape of its landform, then water, whole
 * levels and cover.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type {
  ISiteProfile,
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { cover } from './cover';
import { type IBattlefieldDraft, newDraft } from './draft';
import { lake } from './lake';
import { hills } from './shapes/hills';
import { plain } from './shapes/plain';
import { valley } from './shapes/valley';
import { settle } from './slopes';
import { isLake, isRiver, rivers } from './water';

/** The shape of each landform that can be made. */
const SHAPES: Partial<Record<Landform, (draft: IBattlefieldDraft) => void>> = {
  plain,
  hills,
  valley,
};

/** The waters the plain and the hills are made with. */
const OPEN_GROUND: readonly SiteWater[] = [
  'none',
  'dry_bed',
  'lake',
  'river',
  'frozen_lake',
  'frozen_river',
];
/** For each landform that can be made, the waters it can be made with. */
const PAIRS: Partial<Record<Landform, readonly SiteWater[]>> = {
  plain: OPEN_GROUND,
  hills: OPEN_GROUND,
  valley: ['river', 'dry_bed', 'frozen_river'],
};

/**
 * Whether a map can be made of a landform, and of it with a water and a
 * settlement where they are named. No settlement is built yet.
 */
export const canMake = (
  landform: Landform,
  water?: SiteWater,
  settlement: Settlement = 'none',
): boolean =>
  settlement === 'none' &&
  (water === undefined
    ? PAIRS[landform] !== undefined
    : (PAIRS[landform]?.includes(water) ?? false));

/**
 * The ground of a site on a board of this radius. The same site, radius and
 * state of `random` give the same draft.
 *
 * @throws RangeError for a landform without a shape.
 */
export function makeGround(
  site: ISiteProfile,
  radius: number,
  random: SeededRandom,
): IBattlefieldDraft {
  const shape = SHAPES[site.landform];
  if (!shape) throw new RangeError(`No ground for landform ${site.landform}`);
  const draft = newDraft(site, radius, random);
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
