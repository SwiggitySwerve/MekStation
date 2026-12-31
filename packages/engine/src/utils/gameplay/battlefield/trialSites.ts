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
  coast: { sea: COAST },
  islands: { sea: ISLANDS },
};

/** The smallest map a landform can be made on; absent means any size. */
export const LEAST_RADIUS: Partial<Record<Landform, BattlefieldRadius>> = {
  coast: 8,
};

/** How a player reads the landforms that need a size. */
const NEEDS: Partial<Record<Landform, string>> = { coast: 'A coast needs' };

/** Why a map of this radius cannot be made of a landform, or nothing. */
export function sizeRefusal(
  landform: Landform,
  radius: BattlefieldRadius,
): string | undefined {
  const least = LEAST_RADIUS[landform];
  return least !== undefined && radius < least
    ? `${NEEDS[landform]} a map of radius ${least} or more.`
    : undefined;
}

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
