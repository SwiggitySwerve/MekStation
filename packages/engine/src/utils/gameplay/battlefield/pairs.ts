/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform or a
 * water adds its line here.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { LANDFORM_WORDS, some } from './siteWords';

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

/** The smallest map radius of a landform; absent means any size. */
export const LEAST_RADIUS: Partial<Record<Landform, BattlefieldRadius>> = {
  mountains: 8,
};

/** Why a map of this radius is too small for a landform, or nothing. */
export function sizeRefusal(
  landform: Landform,
  radius: number,
): string | undefined {
  const least = LEAST_RADIUS[landform];
  if (least === undefined || radius >= least) return undefined;
  const word = LANDFORM_WORDS[landform];
  const named = some(word);
  const needs = word.endsWith('s') ? 'need' : 'needs';
  return `${named[0]!.toUpperCase()}${named.slice(1)} ${needs} a map of radius ${least} or more.`;
}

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

/** The landforms works can be laid on, whatever their water. */
const WITH_WORKS: ReadonlySet<Landform> = new Set(['plain', 'hills', 'valley']);

/** Whether field works can be laid on a landform. */
export const canHaveWorks = (landform: Landform): boolean =>
  WITH_WORKS.has(landform);
