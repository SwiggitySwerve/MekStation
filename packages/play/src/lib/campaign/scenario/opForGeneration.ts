/**
 * OpFor BV Matching
 *
 * Implements the OpFor (Opposing Force) BV calculation for Against the Bot
 * (AtB) scenario generation.
 *
 * @module campaign/scenario/opForGeneration
 */

// =============================================================================
// Random Function Type
// =============================================================================

/**
 * Injectable random function for deterministic testing.
 *
 * Returns a value between 0 (inclusive) and 1 (exclusive).
 * This allows tests to inject seeded random values for reproducibility.
 *
 * @example
 * const random: RandomFn = () => Math.random();
 * const seededRandom: RandomFn = () => 0.5;
 */
export type RandomFn = () => number;

// =============================================================================
// OpFor BV Calculation
// =============================================================================

/**
 * Calculate the target Battle Value for the opposing force.
 *
 * Formula: `playerBV × difficultyMultiplier × (75-125% variation)`
 *
 * The variation is calculated as:
 * `variation = (Math.floor(random() * 8) - 3) × 5`
 *
 * This produces 8 possible values:
 * - random 0-1/8 → variation -15 → 85%
 * - random 1-2/8 → variation -10 → 90%
 * - random 2-3/8 → variation -5 → 95%
 * - random 3-4/8 → variation 0 → 100%
 * - random 4-5/8 → variation 5 → 105%
 * - random 5-6/8 → variation 10 → 110%
 * - random 6-7/8 → variation 15 → 115%
 * - random 7-8/8 → variation 20 → 120%
 *
 * @param playerBV - The player force's Battle Value
 * @param difficultyMultiplier - Difficulty scaling (0.5 easy to 2.0 hard)
 * @param random - Injectable random function (0-1 range)
 * @returns The target BV for the opposing force (rounded to whole number)
 *
 * @example
 * const opForBV = calculateOpForBV(100, 1.0, () => Math.random());
 * // Result: 85-120 (75-125% of 100)
 */
export function calculateOpForBV(
  playerBV: number,
  difficultyMultiplier: number,
  random: RandomFn,
): number {
  // Calculate variation: (randomInt(8) - 3) * 5 = -15 to +20
  const variation = (Math.floor(random() * 8) - 3) * 5;

  // Convert to percentage: 100 + variation = 85 to 120
  const targetPct = (100 + variation) / 100;

  // Apply formula: playerBV × difficulty × percentage
  return Math.round(playerBV * difficultyMultiplier * targetPct);
}
