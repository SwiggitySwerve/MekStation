/** The words a sentence about a site uses for its values. */
import type {
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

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

/** "a lake", "an outpost"; words that take no article stand alone. */
export const some = (word: string): string =>
  /^(hills|mountains|islands|farmland|dry ground|open country)$/.test(word)
    ? word
    : `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
