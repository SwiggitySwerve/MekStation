import type {
  BattlefieldResult,
  IBattlefield,
} from '@/types/battlefield/Battlefield';

import { figureWarnings } from '@/utils/gameplay/battlefield/figures';

import { worstFirst } from '../mapOrder';

const result = (
  walk: number,
  cover: number,
  height: number,
  extra: Partial<IBattlefield> = {},
): BattlefieldResult => {
  const figures = {
    walkDifference: walk,
    coverDifference: cover,
    heightDifference: height,
    behind: {
      walkDifference: 'south',
      coverDifference: 'south',
      heightDifference: 'south',
    },
  } as IBattlefield['figures'];
  return {
    ok: true,
    battlefield: {
      figures,
      warnings: figureWarnings(figures),
      uneven: false,
      settlementDropped: false,
      worksDropped: false,
      ...extra,
    } as IBattlefield,
  };
};
const failed = { ok: false, faults: [] } as unknown as BattlefieldResult;
const seeds = (maps: readonly { seed: number }[]) =>
  maps.map((map) => map.seed);

it('puts failed maps first, then warned, then uneven, then even', () => {
  const maps = [
    { seed: 1, result: result(0, 0, 0) },
    // Under every warning, but farther from even than the first.
    { seed: 2, result: result(0, 0.3, 0) },
    { seed: 3, result: result(0.6, 0, 0) },
    { seed: 4, result: failed },
    { seed: 5, result: result(0.6, 0.4, 0) },
  ];
  expect(seeds(worstFirst(maps))).toEqual([4, 5, 3, 2, 1]);
});

it('counts the warnings that are shown, not the warned figures alone', () => {
  const maps = [
    { seed: 1, result: result(0.9, 0, 0) },
    {
      seed: 2,
      result: result(0.6, 0, 0, { uneven: true, settlementDropped: true }),
    },
  ];
  expect(seeds(worstFirst(maps))).toEqual([2, 1]);
});

it('compares each difference with its own warning', () => {
  const maps = [
    // 0.4 of a walk warning of 0.5 is 0.8.
    { seed: 1, result: result(0.4, 0, 0) },
    // 0.33 of a cover warning of 0.35 is 0.94.
    { seed: 2, result: result(0, 0.33, 0) },
    // 1.35 levels of 1.5 is 0.9.
    { seed: 3, result: result(0, 0, 1.35) },
  ];
  expect(seeds(worstFirst(maps))).toEqual([2, 3, 1]);
});

it('keeps equal maps in the order of their numbers, and the list as given', () => {
  const maps = [9, 3, 7].map((seed) => ({ seed, result: result(0, 0, 0) }));
  expect(seeds(worstFirst(maps))).toEqual([3, 7, 9]);
  expect(seeds(maps)).toEqual([9, 3, 7]);
});
