/**
 * Fixed sites for the tests that pin maps: the ones the sandbox offered before
 * it asked the climates.
 */
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { type SiteLevel, withLevels } from '../levels';

/** What every trial site shares: a temperate place without a settlement. */
const TEMPERATE = {
  version: 1,
  climate: 'temperate',
  latitude: 'temperate',
  celsius: 15,
  plants: 'woods',
  settlement: 'none',
  style: 'open',
  airless: false,
  sources: {},
} as const;

const VALLEY: ISiteProfile = {
  ...TEMPERATE,
  landform: 'valley',
  water: 'river',
  relief: 0.45,
  moisture: 0.6,
  vegetation: 0.3,
  groundCover: [
    { terrain: TerrainType.Mud, share: 0.05 },
    { terrain: TerrainType.Rough, share: 0.05 },
  ],
};

const PLAIN: ISiteProfile = {
  ...TEMPERATE,
  landform: 'plain',
  water: 'none',
  relief: 0.12,
  moisture: 0.5,
  vegetation: 0.15,
  groundCover: [{ terrain: TerrainType.Rough, share: 0.05 }],
};

const HILLS: ISiteProfile = {
  ...TEMPERATE,
  landform: 'hills',
  water: 'none',
  relief: 0.42,
  moisture: 0.6,
  vegetation: 0.3,
  groundCover: [{ terrain: TerrainType.Rough, share: 0.05 }],
};

const COAST: ISiteProfile = {
  ...TEMPERATE,
  landform: 'coast',
  water: 'sea',
  relief: 0.3,
  moisture: 0.5,
  vegetation: 0.2,
  groundCover: [
    { terrain: TerrainType.Sand, share: 0.16 },
    { terrain: TerrainType.Rough, share: 0.05 },
  ],
};

const ISLANDS: ISiteProfile = {
  ...TEMPERATE,
  climate: 'tropical',
  latitude: 'tropical',
  celsius: 28,
  plants: 'jungle',
  landform: 'islands',
  water: 'sea',
  relief: 0.35,
  moisture: 0.7,
  vegetation: 0.35,
  groundCover: [{ terrain: TerrainType.Sand, share: 0.25 }],
};

const MOUNTAINS: ISiteProfile = {
  ...TEMPERATE,
  landform: 'mountains',
  water: 'none',
  celsius: 5,
  relief: 0.7,
  moisture: 0.45,
  vegetation: 0.25,
  groundCover: [{ terrain: TerrainType.Rough, share: 0.12 }],
};

const CANYON: ISiteProfile = {
  ...TEMPERATE,
  landform: 'canyon',
  water: 'river',
  relief: 0.5,
  moisture: 0.5,
  vegetation: 0.25,
  groundCover: [{ terrain: TerrainType.Rough, share: 0.1 }],
};

const DRY_CANYON: ISiteProfile = {
  ...TEMPERATE,
  landform: 'canyon',
  water: 'dry_bed',
  climate: 'desert',
  celsius: 35,
  relief: 0.6,
  moisture: 0.1,
  vegetation: 0.04,
  groundCover: [
    { terrain: TerrainType.Rough, share: 0.15 },
    { terrain: TerrainType.Sand, share: 0.45 },
  ],
  style: 'dry',
};

/** A world without air: nothing grows, no water lies, frost-cold. */
const CRATER_FIELD: ISiteProfile = {
  ...TEMPERATE,
  climate: 'airless',
  latitude: 'polar',
  celsius: -60,
  landform: 'crater_field',
  water: 'none',
  relief: 0.35,
  moisture: 0,
  plants: 'none',
  vegetation: 0,
  groundCover: [{ terrain: TerrainType.Rough, share: 0.2 }],
  style: 'sealed',
  airless: true,
};

const MOUNTAIN_SIDE: ISiteProfile = {
  ...TEMPERATE,
  landform: 'mountain_side',
  water: 'none',
  relief: 0.5,
  moisture: 0.5,
  vegetation: 0.22,
  groundCover: [{ terrain: TerrainType.Rough, share: 0.06 }],
};

/** For each landform the waters it is offered with; the first is the usual one. */
export const TRIAL_SITES: Partial<
  Record<Landform, Partial<Record<SiteWater, ISiteProfile>>>
> = {
  plain: {
    none: PLAIN,
    river: { ...PLAIN, water: 'river' },
    lake: { ...PLAIN, water: 'lake' },
  },
  hills: {
    none: HILLS,
    river: { ...HILLS, water: 'river' },
    // Wet ground lies beside the lake of the hills.
    lake: {
      ...HILLS,
      water: 'lake',
      groundCover: [
        ...HILLS.groundCover,
        { terrain: TerrainType.Swamp, share: 0.04 },
      ],
    },
  },
  valley: { river: VALLEY },
  mountains: {
    none: MOUNTAINS,
    river: { ...MOUNTAINS, water: 'river' },
    lake: { ...MOUNTAINS, water: 'lake' },
  },
  canyon: { dry_bed: DRY_CANYON, river: CANYON },
  coast: { sea: COAST },
  islands: { sea: ISLANDS },
  crater_field: { none: CRATER_FIELD },
  mountain_side: { none: MOUNTAIN_SIDE },
};

/**
 * The site of a landform and water with fewer or more woods and hills
 * (`withLevels`). Throws for a pair that is not offered.
 */
export function trialSite(
  landform: Landform,
  water: SiteWater,
  levels: { readonly woods: SiteLevel; readonly hills: SiteLevel },
): ISiteProfile {
  const site = TRIAL_SITES[landform]?.[water];
  if (!site) throw new Error(`No ${landform} site with ${water} is offered.`);
  return withLevels(site, levels);
}
