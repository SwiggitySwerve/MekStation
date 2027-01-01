/** The sites the sandbox offers until a planet can describe its own. */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { type SiteLevel, withLevels } from './levels';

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

type Sites = Partial<
  Record<Landform, Partial<Record<SiteWater, ISiteProfile>>>
>;

/** For each landform the waters it is offered with; the first is the usual one. */
export const TRIAL_SITES: Sites = {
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
  crater_field: { none: CRATER_FIELD },
};

/**
 * Sites that can be made and that the sandbox does not offer yet, because its
 * form has no field for the flank of the mountain nor for the shape of the map
 * it needs. To offer one, move its line into TRIAL_SITES.
 */
export const COMING_SITES: Sites = {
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
