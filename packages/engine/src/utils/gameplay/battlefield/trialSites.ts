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
