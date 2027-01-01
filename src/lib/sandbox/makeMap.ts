/**
 * One map of a sheet of many, as the worker and the page both make it: the
 * generator's answer for a seed and the time it took.
 */
import type {
  BattlefieldRadius,
  BattlefieldResult,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { logger } from '@/utils/logger';

import type { ISheetForce } from './sheetMap';

/** What a sheet asks for. */
export interface IMapBatchRequest {
  readonly site: ISiteProfile;
  readonly radius: BattlefieldRadius;
  readonly seeds: readonly number[];
  /** The units each map's start is checked with. */
  readonly force?: ISheetForce;
}

export interface IMadeMap {
  readonly seed: number;
  /** A map that could not be generated at all has no faults. */
  readonly result: BattlefieldResult;
  /** How long it took, in milliseconds, the check of its start left out. */
  readonly ms: number;
  /** The figures of the units' opening; absent where it was not checked. */
  readonly opening?: IOpeningFigures;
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
