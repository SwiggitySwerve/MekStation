/**
 * One map of a sheet of many, as the worker and the page both make it: the
 * generator's answer for a recipe and the time it took.
 */
import type {
  BattlefieldResult,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { logger } from '@/utils/logger';

export interface IMadeMap {
  readonly seed: number;
  /** A map that could not be generated at all has no faults. */
  readonly result: BattlefieldResult;
  /** How long it took, in milliseconds, the check of its start left out. */
  readonly ms: number;
  /** The figures of the units' opening; absent where it was not checked. */
  readonly opening?: IOpeningFigures;
}

/** The map of one recipe. It never throws. */
export function makeMap(recipe: IBattlefieldRecipe): IMadeMap {
  const began = performance.now();
  let result: BattlefieldResult;
  try {
    result = battlefieldOf(recipe, undefined);
  } catch (error) {
    logger.error('Map could not be generated:', error);
    result = { ok: false, recipe, faults: [] };
  }
  return { seed: recipe.seed, result, ms: performance.now() - began };
}
