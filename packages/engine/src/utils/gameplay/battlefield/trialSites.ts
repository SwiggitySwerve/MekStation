/** The sites the sandbox offers until a planet can describe its own. */
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

/** For each landform the waters it is offered with; the first is the usual one. */
export const TRIAL_SITES: Partial<
  Record<Landform, Partial<Record<SiteWater, ISiteProfile>>>
> = {
  valley: {
    river: {
      version: 1,
      climate: 'temperate',
      latitude: 'temperate',
      celsius: 15,
      landform: 'valley',
      water: 'river',
      relief: 0.45,
      moisture: 0.6,
      plants: 'woods',
      vegetation: 0.3,
      groundCover: [
        { terrain: TerrainType.Mud, share: 0.05 },
        { terrain: TerrainType.Rough, share: 0.05 },
      ],
      settlement: 'none',
      style: 'open',
      airless: false,
      sources: {},
    },
  },
};

/** How much of woods or of hills a player asks for. */
export const SITE_LEVELS = ['less', 'usual', 'more'] as const;
export type SiteLevel = (typeof SITE_LEVELS)[number];

const WOODS: Record<SiteLevel, number> = { less: 0.5, usual: 1, more: 1.6 };
const HILLS: Record<SiteLevel, number> = { less: -0.2, usual: 0, more: 0.2 };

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
    relief: share(site.relief + HILLS[hills]),
  };
}
