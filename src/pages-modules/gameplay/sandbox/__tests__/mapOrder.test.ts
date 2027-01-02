import { FIRST_RECIPE } from '@/lib/sandbox/sandboxSetup';

import { excessOf, warnedFirst } from '../mapOrder';

/** A map with its warnings and how far over a limit it is. */
const map = (seed: number, warnings: number, excess: number) => ({
  seed,
  warnings: Array.from({ length: warnings }, (_, i) => `warning ${i}`),
  excess,
});
const seeds = (maps: readonly { seed: number }[]) =>
  maps.map((one) => one.seed);

it('puts warned maps first, the one farthest over a limit ahead', () => {
  const maps = [
    map(1, 0, 0),
    map(2, 1, 1.1),
    // One warning far over counts for more than two barely over.
    map(3, 1, 2),
    map(5, 2, 1.2),
    map(4, 0, 0),
  ];
  expect(seeds(warnedFirst(maps))).toEqual([3, 5, 2, 1, 4]);
});

it('keeps equal ones in the order of their numbers, and the list as given', () => {
  const maps = [map(9, 1, 2), map(3, 1, 2), map(7, 0, 0), map(6, 0, 0)];
  expect(seeds(warnedFirst(maps))).toEqual([3, 9, 6, 7]);
  expect(seeds(maps)).toEqual([9, 3, 7, 6]);
});

it('measures the excess over a limit, the height of the units included', () => {
  const ground = {
    recipe: FIRST_RECIPE,
    warnings: ['walkDifference' as const],
    figures: { walkDifference: 0.6, coverDifference: 0.3 } as never,
  };
  // 0.6 of 0.5; the cover, under its limit, is not counted.
  expect(excessOf(ground)).toBeCloseTo(1.2);
  // 4 levels where 2 are allowed.
  expect(
    excessOf(ground, { heightGap: 4, lower: 'south', seen: 0, pairs: 1 }),
  ).toBe(2);
  expect(
    excessOf(
      { ...ground, warnings: [] },
      { heightGap: 2, lower: 'south', seen: 0, pairs: 1 },
    ),
  ).toBe(0);
  // On a climb one side is to start high.
  const site = { ...FIRST_RECIPE.site, landform: 'mountain_climb' as const };
  expect(
    excessOf(
      { ...ground, recipe: { ...FIRST_RECIPE, site } },
      { heightGap: 4, lower: 'south', seen: 0, pairs: 1 },
    ),
  ).toBeCloseTo(1.2);
});
