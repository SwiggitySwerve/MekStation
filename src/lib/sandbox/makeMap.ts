/**
 * One map of a sheet of many, as the worker and the page both make it: the
 * generator's answer for a seed and the time it took.
 */
import type {
  BattlefieldResult,
  IBattlefieldSize,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { storedSize } from '@/utils/gameplay/boardShape';
import { logger } from '@/utils/logger';

/** What a sheet asks for. */
export interface IMapBatchRequest {
  readonly site: ISiteProfile;
  readonly size: IBattlefieldSize;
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
  size: IBattlefieldSize,
  seed: number,
): IMadeMap {
  const request = { site, seed, ...storedSize(size) };
  const began = performance.now();
  let result: BattlefieldResult;
  try {
    result = generateBattlefield(request);
  } catch (error) {
    logger.error('Map could not be generated:', error);
    result = {
      ok: false,
      recipe: { ...request, generatorVersion: GENERATOR_VERSION },
      faults: [],
    };
  }
  return { seed, result, ms: performance.now() - began };
}
