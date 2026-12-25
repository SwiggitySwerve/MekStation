import { getTwoD6HitProbability } from '../forecast';

/** Percent of the 36 rolls of two dice that reach `target`. */
function countedOdds(target: number): number {
  let hits = 0;
  for (let a = 1; a <= 6; a++)
    for (let b = 1; b <= 6; b++) if (a + b >= target) hits++;
  return Math.round((hits / 36) * 100);
}

it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 20])(
  'gives the odds of rolling %i or more on two dice',
  (target) => {
    expect(getTwoD6HitProbability(target)).toBe(countedOdds(target));
  },
);
