/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform or a
 * water adds its line here.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  CanyonRuns,
  ISiteProfile,
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { isOfferedSize } from '@/utils/gameplay/mapRadii';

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
  mountain_side: ['none'],
  mountain_climb: ['none'],
  coast: ['sea'],
  islands: ['sea'],
};
/** The landforms a rectangle can be. */
const ON_RECTANGLES: ReadonlySet<Landform> = new Set([
  'plain',
  'hills',
  'valley',
  'canyon',
  'mountain_side',
  'mountain_climb',
]);
/** Of these the ones a hexagon cannot be. */
const NEEDS_RECTANGLE: ReadonlySet<Landform> = new Set([
  'mountain_side',
  'mountain_climb',
]);
/**
 * Landforms that only a choice by name gives: uneven on purpose, so no map
 * number, planet or campaign may draw one.
 */
export const BY_NAME_ONLY: ReadonlySet<Landform> = new Set(['mountain_climb']);

/** Whether one force holds the height on purpose. */
export const isClimb = ({
  landform,
}: Pick<ISiteProfile, 'landform'>): boolean => landform === 'mountain_climb';

/** Why a landform cannot be made on any hexagon, or nothing. */
export const hexagonRefusal = (landform: Landform): string | undefined =>
  NEEDS_RECTANGLE.has(landform)
    ? `A ${LANDFORM_WORDS[landform]} needs a long or wide map.`
    : undefined;

/** The smallest map radius of a landform; absent means any size. */
export const LEAST_RADIUS: Partial<Record<Landform, BattlefieldRadius>> = {
  coast: 8,
  islands: 8,
  mountains: 8,
};

/** That something needs a larger map than one of this radius, or nothing. */
const tooSmall = (
  needs: string,
  least: BattlefieldRadius | undefined,
  radius: number,
): string | undefined =>
  least === undefined || radius >= least
    ? undefined
    : `${needs} a map of radius ${least} or more.`;

/** Why a hexagon of this radius is too small for a landform, or nothing. */
export function tooSmallFor(
  landform: Landform,
  radius: number,
): string | undefined {
  const word = LANDFORM_WORDS[landform];
  const named = some(word);
  return tooSmall(
    `${named[0]!.toUpperCase()}${named.slice(1)} ${word.endsWith('s') ? 'need' : 'needs'}`,
    LEAST_RADIUS[landform],
    radius,
  );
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

/**
 * The landforms works can be laid on, and the smallest map for them. Each kind
 * of hills and valley was over a limit at radius 5 in its worst climate: works
 * left out on more than 2% of the maps, or uneven starts on more than 2%.
 */
const LEAST_WITH_WORKS: Partial<Record<Landform, BattlefieldRadius>> = {
  plain: 5,
  hills: 8,
  valley: 8,
};

/** Why works cannot be laid on a map like this, or nothing. */
export function worksRefusal(
  landform: Landform,
  { radius, halfWidth }: IBoardSize,
): string | undefined {
  if (halfWidth !== undefined)
    return 'A long or wide map cannot have ramparts yet.';
  const least = LEAST_WITH_WORKS[landform];
  const place = `${landform === 'plain' || landform === 'hills' ? 'on' : 'in'} ${some(LANDFORM_WORDS[landform])}`;
  return least === undefined
    ? `Ramparts cannot be laid ${place} yet.`
    : tooSmall(`Ramparts ${place} need`, least, radius);
}

/**
 * How a canyon runs on a board: from one force to the other, or between them.
 * Nothing on a hexagon, whose canyon takes either way. Where the site does not
 * say, the long side of the board decides.
 */
export const canyonRunsOn = (
  { radius, halfWidth }: IBoardSize,
  { canyonRuns }: Pick<ISiteProfile, 'canyonRuns'> = {},
): CanyonRuns | undefined =>
  halfWidth === undefined
    ? undefined
    : (canyonRuns ?? (radius > halfWidth ? 'along' : 'across'));

/**
 * Why a site cannot be made on a board of this size, or nothing: `canMake` says
 * what goes together on every board.
 */
export function sizeRefusal(
  size: IBoardSize,
  { landform, settlement }: Pick<ISiteProfile, 'landform' | 'settlement'>,
  convoy = false,
): string | undefined {
  if (!isOfferedSize(size)) return 'No map of this size can be made.';
  if (size.halfWidth === undefined)
    return hexagonRefusal(landform) ?? tooSmallFor(landform, size.radius);
  if (settlement !== 'none')
    return 'A long or wide map cannot have a settlement yet.';
  if (convoy) return 'A long or wide map cannot have a convoy yet.';
  if (!ON_RECTANGLES.has(landform))
    return `A long or wide map cannot be ${some(LANDFORM_WORDS[landform])} yet.`;
  return undefined;
}
