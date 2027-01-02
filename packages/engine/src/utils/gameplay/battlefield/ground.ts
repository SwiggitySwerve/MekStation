/**
 * The natural ground of a map: the shape of its landform, then water, whole
 * levels and cover.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IStartRows } from '@/types/battlefield/Battlefield';
import type { ISiteProfile, Landform } from '@/types/battlefield/SiteProfile';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { cover } from './cover';
import { type IBattlefieldDraft, newDraft } from './draft';
import { lake } from './lake';
import { canyon } from './shapes/canyon';
import { coast } from './shapes/coast';
import { craterField } from './shapes/craterField';
import { hills } from './shapes/hills';
import { islands } from './shapes/islands';
import { mountainClimb } from './shapes/mountainClimb';
import { closeRange, mountains } from './shapes/mountains';
import { mountainSide } from './shapes/mountainSide';
import { plain } from './shapes/plain';
import { valley } from './shapes/valley';
import { settle } from './slopes';
import { isLake, isRiver, rivers } from './water';

/** The shape of each landform that can be made. */
const SHAPES: Partial<Record<Landform, (draft: IBattlefieldDraft) => void>> = {
  plain,
  hills,
  valley,
  mountains,
  coast,
  islands,
  canyon,
  crater_field: craterField,
  mountain_side: mountainSide,
  mountain_climb: mountainClimb,
};

/**
 * The ground of a site on a board of this size. The same site, size, start
 * rows and state of `random` give the same draft.
 *
 * @throws RangeError for a landform without a shape.
 */
export function makeGround(
  site: ISiteProfile,
  size: IBoardSize,
  random: SeededRandom,
  rows?: IStartRows,
): IBattlefieldDraft {
  const shape = SHAPES[site.landform];
  if (!shape) throw new RangeError(`No ground for landform ${site.landform}`);
  const draft = newDraft(site, size, random, rows);
  shape(draft);
  // No height stays below 0.
  const lowest = Math.min(...draft.height);
  for (let i = 0; i < draft.board.count; i++)
    draft.height[i]! -= Math.min(0, lowest);
  // Airless ground gets no water of any kind, not even a dry bed, whatever the
  // site asks: `climateRules.ts` offers none there.
  const water = !site.airless;
  if (water && isLake(site)) lake(draft);
  if (water && isRiver(site)) rivers(draft);
  else draft.rivers.length = 0;
  settle(draft);
  closeRange(draft);
  cover(draft);
  return draft;
}
