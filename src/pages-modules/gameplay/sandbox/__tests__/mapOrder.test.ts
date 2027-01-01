import type {
  BattlefieldResult,
  IBattlefield,
} from '@/types/battlefield/Battlefield';

import { figureWarnings } from '@/utils/gameplay/battlefield/figures';

import { warnedFirst } from '../mapOrder';
import { warningsOf } from '../MapReport';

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
      ...extra,
    } as IBattlefield,
  };
};
/** A map with the warnings shown of it, and `more` from its opening. */
const map = (seed: number, of: BattlefieldResult, ...more: string[]) => ({
  seed,
  result: of,
  warnings: of.ok ? [...warningsOf(of.battlefield), ...more] : more,
});
const seeds = (maps: readonly { seed: number }[]) =>
  maps.map((one) => one.seed);

it('puts warned maps first, then the others by their number', () => {
  const maps = [
    map(1, result(0, 0, 0)),
    // Under every warning, but farther from even than the first.
    map(2, result(0, 0.3, 0)),
    map(3, result(0.6, 0, 0)),
    map(5, result(0.6, 0.4, 0)),
    map(4, result(0, 0, 0)),
  ];
  expect(seeds(warnedFirst(maps))).toEqual([5, 3, 1, 2, 4]);
});

it('counts every warning that is shown, that of the start too', () => {
  const maps = [
    map(1, result(0.9, 0, 0)),
    map(2, result(0.6, 0, 0, { uneven: true, settlementDropped: true })),
    map(3, result(0, 0, 0), 'Your units start lower.'),
  ];
  expect(seeds(warnedFirst(maps))).toEqual([2, 1, 3]);
});

it('orders warned maps of one count by the difference nearest its warning', () => {
  const maps = [
    // 0.6 of a walk warning of 0.5 is 1.2.
    map(1, result(0.6, 0, 0)),
    // 0.5 of a cover warning of 0.35 is 1.43.
    map(2, result(0, 0.5, 0)),
  ];
  expect(seeds(warnedFirst(maps))).toEqual([2, 1]);
});

it('leaves the list given as it is', () => {
  const maps = [9, 3, 7].map((seed) => map(seed, result(0, 0, 0)));
  expect(seeds(warnedFirst(maps))).toEqual([3, 7, 9]);
  expect(seeds(maps)).toEqual([9, 3, 7]);
});
