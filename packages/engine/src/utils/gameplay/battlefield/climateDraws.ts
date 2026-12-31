/** The draws of a site: a stream for each value and what is drawn from it. */
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import type { Weights } from './climateTable';

/** A stream of its own for each value, so a value added later moves no other. */
export const streamOf = (...key: readonly (string | number)[]): SeededRandom =>
  new SeededRandom(identitySeed(key.join('|')));

/** The key of one weight, drawn by the weights. Some weight must be above 0. */
export function pick<K extends string>(
  weights: Weights<K>,
  random: SeededRandom,
): K {
  const entries = (Object.entries(weights) as [K, number][]).filter(
    ([, w]) => w > 0,
  );
  let left = random.nextInt(entries.reduce((sum, [, w]) => sum + w, 0));
  for (const [key, weight] of entries) if ((left -= weight) < 0) return key;
  throw new Error('Nothing to draw from');
}

export const clamp = (
  value: number,
  [min, max]: readonly [number, number],
): number => Math.min(max, Math.max(min, value));

/** A value between the ends of the quartiles, a quarter of them in each. */
export function usual(
  quartiles: readonly number[],
  random: SeededRandom,
): number {
  const at = random.nextInt(4);
  return (
    quartiles[at]! + random.nextInt(quartiles[at + 1]! - quartiles[at]! + 1)
  );
}
