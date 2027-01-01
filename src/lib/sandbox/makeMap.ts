/**
 * One map of a sheet of many, as the worker and the page both make it: the
 * generator's answer for a seed and the time it took.
 */
import type {
  BattlefieldResult,
  IBattlefieldRequest,
} from '@/types/battlefield/Battlefield';

import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { logger } from '@/utils/logger';

/** What a sheet asks for: the same map for each of its seeds. */
export interface IMapBatchRequest extends Omit<IBattlefieldRequest, 'seed'> {
  readonly seeds: readonly number[];
}

export interface IMadeMap {
  readonly seed: number;
  /** A map that could not be generated at all has no faults. */
  readonly result: BattlefieldResult;
  /** How long it took, in milliseconds. */
  readonly ms: number;
}

/** The map of one request. It never throws. */
export function makeMap(request: IBattlefieldRequest): IMadeMap {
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
  return { seed: request.seed, result, ms: performance.now() - began };
}
