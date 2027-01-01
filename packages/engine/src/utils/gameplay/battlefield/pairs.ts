/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform, a
 * water or a settlement adds its line here.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { LANDFORM_WORDS, SETTLEMENT_WORDS, some } from './siteWords';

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
  canyon: ['dry_bed', 'river'],
  crater_field: ['none'],
  mountains: ['none', 'river', 'lake'],
};
/** Ground gentle enough for streets and fields. */
const GENTLE: readonly Landform[] = ['plain', 'hills', 'valley'];
/** For each settlement that can be built, the landforms it can stand on. */
const SETTLED: Partial<Record<Settlement, readonly Landform[]>> = {
  village: GENTLE,
  farmland: GENTLE,
  town: GENTLE,
};

/** The smallest map radius of a landform; absent means any size. */
export const LEAST_RADIUS: Partial<Record<Landform, BattlefieldRadius>> = {
  mountains: 8,
};

/** The smallest map radius of a settlement; absent means any size. */
const LEAST_SETTLED: Partial<Record<Settlement, BattlefieldRadius>> = {
  farmland: 8,
};

/** The smallest map radius of a landform with a settlement. */
export const leastRadius = (
  landform: Landform,
  settlement: Settlement = 'none',
): BattlefieldRadius =>
  Math.max(
    LEAST_RADIUS[landform] ?? 5,
    LEAST_SETTLED[settlement] ?? 5,
  ) as BattlefieldRadius;

/** Why a map of this radius is too small for a landform and settlement, or nothing. */
export function sizeRefusal(
  landform: Landform,
  radius: number,
  settlement: Settlement = 'none',
): string | undefined {
  const least = leastRadius(landform, settlement);
  if (radius >= least) return undefined;
  const word =
    radius < (LEAST_RADIUS[landform] ?? 0)
      ? LANDFORM_WORDS[landform]
      : SETTLEMENT_WORDS[settlement];
  const named = some(word);
  const needs = word.endsWith('s') ? 'need' : 'needs';
  return `${named[0]!.toUpperCase()}${named.slice(1)} ${needs} a map of radius ${least} or more.`;
}

/**
 * Whether a map can be made of a landform, and of it with a water and a
 * settlement where they are named.
 */
export const canMake = (
  landform: Landform,
  water?: SiteWater,
  settlement: Settlement = 'none',
): boolean =>
  (settlement === 'none' ||
    (SETTLED[settlement]?.includes(landform) ?? false)) &&
  (water === undefined
    ? PAIRS[landform] !== undefined
    : (PAIRS[landform]?.includes(water) ?? false));
