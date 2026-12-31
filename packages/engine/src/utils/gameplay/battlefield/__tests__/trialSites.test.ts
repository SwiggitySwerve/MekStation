import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { TRIAL_SITES, trialSite } from '../trialSites';

const usual = TRIAL_SITES.valley!.river!;
const of = (woods: 'less' | 'usual' | 'more', hills: typeof woods) =>
  trialSite('valley', 'river', { woods, hills });

it('leaves the usual site as it is', () => {
  expect(of('usual', 'usual')).toEqual(usual);
});

it('halves the woods or gives 1.6 times as many', () => {
  expect(of('less', 'usual').vegetation).toBeCloseTo(0.15);
  expect(of('more', 'usual').vegetation).toBeCloseTo(0.48);
  expect(of('less', 'usual').relief).toBe(usual.relief);
});

it('lowers or raises the hills by 0.2', () => {
  expect(of('usual', 'less').relief).toBeCloseTo(0.25);
  expect(of('usual', 'more').relief).toBeCloseTo(0.65);
  expect(of('usual', 'more').vegetation).toBe(usual.vegetation);
});

/** A stand-in landform, taken out again after its test. */
const standIn = (change: Partial<ISiteProfile>) => {
  TRIAL_SITES.plain = { none: { ...usual, landform: 'plain', ...change } };
};
const offered = TRIAL_SITES.plain;
afterEach(() => {
  TRIAL_SITES.plain = offered;
});

it('keeps the hills and the woods between 0 and 1', () => {
  standIn({ relief: 0.1, vegetation: 0.9 });
  const choice = { woods: 'more', hills: 'less' } as const;
  expect(trialSite('plain', 'none', choice)).toMatchObject({
    relief: 0,
    vegetation: 1,
  });
  standIn({ relief: 0.95 });
  expect(
    trialSite('plain', 'none', { woods: 'usual', hills: 'more' }).relief,
  ).toBe(1);
});

it('grows nothing where nothing grows', () => {
  standIn({ plants: 'none', vegetation: 0 });
  expect(
    trialSite('plain', 'none', { woods: 'more', hills: 'usual' }).vegetation,
  ).toBe(0);
});

it('has no site for a water the landform is not offered with', () => {
  expect(() =>
    trialSite('valley', 'lake', { woods: 'usual', hills: 'usual' }),
  ).toThrow('No valley site with lake is offered.');
});
