/** The words a sentence about a site uses for its values. */
import type {
  ISiteProfile,
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { titleWords } from '@/utils/formatting/titleWords';

export const LANDFORM_WORDS: Record<Landform, string> = {
  plain: 'plain',
  hills: 'hills',
  mountains: 'mountains',
  valley: 'valley',
  canyon: 'canyon',
  coast: 'coast',
  islands: 'islands',
  crater_field: 'crater field',
  mountain_side: 'mountain side',
  mountain_climb: 'mountain climb',
};
export const WATER_WORDS: Record<SiteWater, string> = {
  none: 'dry ground',
  dry_bed: 'dry bed',
  lake: 'lake',
  river: 'river',
  sea: 'sea',
  frozen_lake: 'frozen lake',
  frozen_river: 'frozen river',
  frozen_sea: 'frozen sea',
};
export const SETTLEMENT_WORDS: Record<Settlement, string> = {
  none: 'open country',
  outpost: 'outpost',
  farmland: 'farmland',
  village: 'village',
  town: 'town',
  city: 'city',
  industrial: 'industrial area',
  spaceport: 'spaceport',
};

/** What the player reads of a map whose settlement was left out. */
export const settlementDroppedText = ({
  settlement,
}: Pick<ISiteProfile, 'settlement'>): string =>
  `The ${SETTLEMENT_WORDS[settlement]} did not fit, so the map has no buildings.`;

/** "a lake", "an outpost"; words that take no article stand alone. */
export const some = (word: string): string =>
  /^(hills|mountains|islands|farmland|dry ground|open country)$/.test(word)
    ? word
    : `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;

/**
 * A site as a title: "Temperate Hills, River, Town"; dry ground and open country
 * are not named.
 */
export const siteTitle = ({
  climate,
  landform,
  water,
  settlement,
}: Pick<
  ISiteProfile,
  'climate' | 'landform' | 'water' | 'settlement'
>): string =>
  [
    `${climate} ${LANDFORM_WORDS[landform]}`,
    ...(water === 'none' ? [] : [WATER_WORDS[water]]),
    ...(settlement === 'none' ? [] : [SETTLEMENT_WORDS[settlement]]),
  ]
    .map(titleWords)
    .join(', ');
