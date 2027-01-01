/**
 * One map of a sheet of many, as the worker and the page both make it: the
 * generator's answer for a seed and the time it took.
 */
import type {
  BattlefieldRadius,
  BattlefieldResult,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { logger } from '@/utils/logger';

/** What a sheet asks for. */
export interface IMapBatchRequest {
  readonly site: ISiteProfile;
  readonly radius: BattlefieldRadius;
  readonly seeds: readonly number[];
}

export interface IMadeMap {
  readonly seed: number;
  /** A map that could not be generated at all has no faults. */
  readonly result: BattlefieldResult;
  /** How long it took, in milliseconds. */
  readonly ms: number;
}

/** The map of one seed. It never throws. */
export function makeMap(
  site: ISiteProfile,
  radius: BattlefieldRadius,
  seed: number,
): IMadeMap {
  const began = performance.now();
  let result: BattlefieldResult;
  try {
    result = generateBattlefield({ site, radius, seed });
  } catch (error) {
    logger.error('Map could not be generated:', error);
    result = {
      ok: false,
      recipe: { site, radius, seed, generatorVersion: GENERATOR_VERSION },
      faults: [],
    };
  }
  return { seed, result, ms: performance.now() - began };
}
