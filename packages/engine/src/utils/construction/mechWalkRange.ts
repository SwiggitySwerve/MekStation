import {
  calculateEngineRating,
  LARGE_ENGINE_ABOVE_RATING,
} from './engineCalculations';

/** Highest 'Mech engine rating (MegaMek 48fcb2f64 Engine.java:255). */
export const MAX_ENGINE_RATING = 500;

/**
 * New Mech starters stop short of a large engine: its two extra center torso
 * slots would not leave every starter buildable.
 */
export const STARTER_MAX_ENGINE_RATING = LARGE_ENGINE_ABOVE_RATING;

/** Minimum engine rating */
export const MIN_ENGINE_RATING = 10;

/**
 * Get valid Walk MP range for a given tonnage and cockpit.
 * The engine the owner sizes for the top walk must stay within 10 and
 * `maxRating`: a primitive
 * cockpit needs walk x tonnage x 1.2, so its top walk can be lower. MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878
 * refuses a speed whose engine exceeds the maximum (BMStructureTab.java:626-632)
 * and keeps the old walk (BMStructureTab.java:1512-1515).
 */
export function getWalkMPRange(
  tonnage: number,
  cockpitType = '',
  maxRating = MAX_ENGINE_RATING,
): { min: number; max: number } {
  const minWalk = Math.max(1, Math.ceil(MIN_ENGINE_RATING / tonnage));
  let maxWalk = Math.min(12, Math.floor(maxRating / tonnage));
  while (
    maxWalk > minWalk &&
    calculateEngineRating(tonnage, maxWalk, cockpitType) > maxRating
  ) {
    maxWalk -= 1;
  }

  return { min: minWalk, max: maxWalk };
}
