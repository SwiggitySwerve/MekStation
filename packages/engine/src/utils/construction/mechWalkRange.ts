/** @spec openspec/specs/construction-rules-core/spec.md */
import { calculateEngineRating } from './engineCalculations';

/** Maximum engine rating per BattleTech TechManual */
export const MAX_ENGINE_RATING = 400;

/** Minimum engine rating */
export const MIN_ENGINE_RATING = 10;

/**
 * Get valid Walk MP range for a given tonnage and cockpit.
 * The engine the owner sizes for the top walk must stay within 10-400: a primitive
 * cockpit needs walk x tonnage x 1.2, so its top walk can be lower. MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878
 * refuses a speed whose engine exceeds the maximum (BMStructureTab.java:626-632)
 * and keeps the old walk (BMStructureTab.java:1512-1515).
 */
export function getWalkMPRange(
  tonnage: number,
  cockpitType = '',
): { min: number; max: number } {
  const minWalk = Math.max(1, Math.ceil(MIN_ENGINE_RATING / tonnage));
  let maxWalk = Math.min(12, Math.floor(MAX_ENGINE_RATING / tonnage));
  while (
    maxWalk > minWalk &&
    calculateEngineRating(tonnage, maxWalk, cockpitType) > MAX_ENGINE_RATING
  ) {
    maxWalk -= 1;
  }

  return { min: minWalk, max: maxWalk };
}
