/** The sites the sandbox offers until a planet can describe its own. */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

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

/** The smallest map a landform can be made on, where that is not the smallest. */
export const LEAST_RADIUS: Partial<Record<Landform, BattlefieldRadius>> = {
  mountains: 8,
};

/** What a player is told where a map is too small for its landform. */
export const TOO_SMALL: Partial<Record<Landform, string>> = {
  mountains: 'Mountains need a map of radius 8 or more.',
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
};

/** How much of woods or of hills a player asks for. */
export const SITE_LEVELS = ['less', 'usual', 'more'] as const;
export type SiteLevel = (typeof SITE_LEVELS)[number];

const WOODS: Record<SiteLevel, number> = { less: 0.5, usual: 1, more: 1.6 };
const RELIEF_CHANGE: Record<SiteLevel, number> = {
  less: -0.2,
  usual: 0,
  more: 0.2,
};

const share = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * The site of a landform and water with fewer or more woods and hills: woods
 * halve or multiply the vegetation by 1.6, hills take 0.2 from the relief or
 * add it, both kept between 0 and 1. Throws for a pair that is not offered.
 */
export function trialSite(
  landform: Landform,
  water: SiteWater,
  { woods, hills }: { readonly woods: SiteLevel; readonly hills: SiteLevel },
): ISiteProfile {
  const site = TRIAL_SITES[landform]?.[water];
  if (!site) throw new Error(`No ${landform} site with ${water} is offered.`);
  return {
    ...site,
    vegetation: share(site.vegetation * WOODS[woods]),
    relief: share(site.relief + RELIEF_CHANGE[hills]),
  };
}
