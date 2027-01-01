/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform, a
 * water or a settlement adds its line here.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { isOfferedSize } from '@/utils/gameplay/mapRadii';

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
  coast: ['sea'],
  islands: ['sea'],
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
  coast: 8,
  islands: 8,
  mountains: 8,
};

/** The smallest map radius of a settlement; absent means any size. */
const LEAST_SETTLED: Partial<Record<Settlement, BattlefieldRadius>> = {
  farmland: 8,
};

/** Why a hexagon of this radius is too small for a landform and settlement, or nothing. */
export function tooSmallFor(
  landform: Landform,
  radius: number,
  settlement: Settlement = 'none',
): string | undefined {
  const ofLand = LEAST_RADIUS[landform] ?? 0;
  const least = Math.max(ofLand, LEAST_SETTLED[settlement] ?? 0);
  if (radius >= least) return undefined;
  const word =
    radius < ofLand ? LANDFORM_WORDS[landform] : SETTLEMENT_WORDS[settlement];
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

/**
 * Why a site cannot be made on a board of this size, or nothing. A hexagon on
 * offer takes every site that it is not too small for: `canMake` says what goes
 * together on every board.
 */
export function sizeRefusal(
  size: IBoardSize,
  { landform, settlement }: Pick<ISiteProfile, 'landform' | 'settlement'>,
  convoy = false,
): string | undefined {
  if (!isOfferedSize(size)) return 'No map of this size can be made.';
  const { radius, halfWidth } = size;
  if (halfWidth === undefined) return tooSmallFor(landform, radius, settlement);
  if (halfWidth > radius) return 'A wide map cannot be made yet.';
  if (settlement !== 'none') return 'A long map cannot have a settlement yet.';
  if (convoy) return 'A long map cannot have a convoy yet.';
  if (landform !== 'valley') return 'A long map can only be a valley so far.';
  return undefined;
}
