/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform, a
 * water or a settlement adds its line here.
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
  mountain_side: ['none'],
  mountain_climb: ['none'],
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
  least: number | undefined,
  radius: number,
): string | undefined =>
  least === undefined || radius >= least
    ? undefined
    : `${needs} a map of radius ${least} or more.`;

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
  const word =
    radius < ofLand ? LANDFORM_WORDS[landform] : SETTLEMENT_WORDS[settlement];
  const named = some(word);
  return tooSmall(
    `${named[0]!.toUpperCase()}${named.slice(1)} ${word.endsWith('s') ? 'need' : 'needs'}`,
    least,
    radius,
  );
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
 * The landforms works can be laid on, and the smallest map for them. Each kind
 * of hills and valley was over a limit at radius 5 in its worst climate: works
 * left out on more than 2% of the maps, or uneven starts on more than 2%.
 */
const LEAST_WITH_WORKS: Partial<Record<Landform, BattlefieldRadius>> = {
  plain: 5,
  hills: 8,
  valley: 8,
};

/**
 * The same beside a settlement, where that needs more room. Only a town in a wet
 * valley is over the limit of 2% here, at every size: one map in ten says that
 * its works did not fit.
 */
const LEAST_BESIDE: Partial<
  Record<Settlement, Partial<Record<Landform, BattlefieldRadius>>>
> = {
  village: { valley: 12 },
  farmland: { hills: 12, valley: 12 },
  town: { hills: 12, valley: 12 },
};

/** Why works cannot be laid on a map like this, or nothing. */
export function worksRefusal(
  { landform, settlement }: Pick<ISiteProfile, 'landform' | 'settlement'>,
  { radius, halfWidth }: IBoardSize,
): string | undefined {
  if (halfWidth !== undefined)
    return 'A long or wide map cannot have ramparts yet.';
  const ofLand = LEAST_WITH_WORKS[landform];
  const beside = LEAST_BESIDE[settlement]?.[landform];
  const least = beside ?? ofLand;
  // The settlement is named where it is the reason.
  const company =
    beside !== undefined && ofLand !== undefined && radius >= ofLand
      ? ` with ${some(SETTLEMENT_WORDS[settlement])}`
      : '';
  const place = `${landform === 'plain' || landform === 'hills' ? 'on' : 'in'} ${some(LANDFORM_WORDS[landform])}${company}`;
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
    return (
      hexagonRefusal(landform) ?? tooSmallFor(landform, size.radius, settlement)
    );
  if (settlement !== 'none')
    return 'A long or wide map cannot have a settlement yet.';
  if (convoy) return 'A long or wide map cannot have a convoy yet.';
  if (!ON_RECTANGLES.has(landform))
    return `A long or wide map cannot be ${some(LANDFORM_WORDS[landform])} yet.`;
  return undefined;
}
