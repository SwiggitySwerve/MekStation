/** The chance of rolling a to-hit number, as shown to the player. */
import { bestTwoOfThreeProbability } from '../naturalAptitude';

/**
 * 2d6 probability table — chance of rolling >= TN on 2d6.
 * Indexed by target number (2..12). TN <= 2 always hits (100%);
 * TN > 12 always misses (0%).
 */
const TWO_D6_HIT_PROBABILITY: Record<number, number> = {
  2: 100,
  3: 97,
  4: 92,
  5: 83,
  6: 72,
  7: 58,
  8: 42,
  9: 28,
  10: 17,
  11: 8,
  12: 3,
};

/**
 * Get the 2d6 hit probability (percentage 0-100) for a target number.
 * Out-of-bounds TNs cap at the limits.
 */
export function getTwoD6HitProbability(
  targetNumber: number,
  aptitude = false,
): number {
  if (aptitude)
    return Math.round(bestTwoOfThreeProbability(targetNumber) * 100);
  if (targetNumber <= 2) return 100;
  if (targetNumber >= 13) return 0;
  return TWO_D6_HIT_PROBABILITY[targetNumber] ?? 0;
}
