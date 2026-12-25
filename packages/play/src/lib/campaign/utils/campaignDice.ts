import type { RandomFn } from './campaignRng';

/** One six-sided die, 1 to 6, read from one call of `random`. */
export function roll1d6(random: RandomFn = Math.random): number {
  return Math.floor(random() * 6) + 1;
}

/** Two six-sided dice added up, 2 to 12, read from two calls of `random`. */
export function roll2d6(random: RandomFn = Math.random): number {
  return roll1d6(random) + roll1d6(random);
}
