/**
 * Era Utility Functions
 *
 * Determines the era of a year.
 */

import {
  type Era,
  getEraForYear as getCanonicalEraForYear,
  isYearInEra as isCanonicalYearInEra,
} from '../../types/temporal/Era';

/**
 * Determine the era for a given year
 *
 * @param year - The year to check
 * @returns The era that contains the given year, or undefined if year is out of range
 */
export function getEraForYear(year: number): Era | undefined {
  if (!Number.isFinite(year)) {
    return undefined;
  }

  const era = getCanonicalEraForYear(year);
  // Preserve this utility's out-of-range result instead of the owner's fallback.
  return isCanonicalYearInEra(year, era) ? era : undefined;
}
