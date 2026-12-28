/** The chance of rolling a to-hit number, as shown to the player. */
import { getProbability } from './aggregation';

/**
 * Get the 2d6 hit probability (percentage 0-100) for a target number.
 * Out-of-bounds TNs cap at the limits.
 */
export function getTwoD6HitProbability(
  targetNumber: number,
  aptitude = false,
): number {
  return Math.round(getProbability(targetNumber, aptitude) * 100);
}
