/**
 * Tech Rating System Types
 *
 * Defines technology availability and rating classifications.
 */

/**
 * Tech rating enumeration (A through F)
 */
enum TechRating {
  A = 'A', // Primitive
  B = 'B', // Pre-Industrial
  C = 'C', // Industrial
  D = 'D', // High-Tech
  E = 'E', // Advanced
  F = 'F', // Experimental
}

/**
 * Tech rating comparison values
 */
export const TECH_RATING_VALUES: Record<TechRating, number> = {
  [TechRating.A]: 0,
  [TechRating.B]: 1,
  [TechRating.C]: 2,
  [TechRating.D]: 3,
  [TechRating.E]: 4,
  [TechRating.F]: 5,
};
