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

// Vegetation and relief of every offered site at every choice, as
// `trialSite` gave them before the change moved to `climate.ts`.
it('gives every offered site the same woods and hills as before', () => {
  const levels = ['less', 'usual', 'more'] as const;
  const of = (
    landform: 'plain' | 'hills' | 'valley',
    water: 'none' | 'river' | 'lake',
  ) =>
    levels
      .map((woods) =>
        levels
          .map((hills) => {
            const site = trialSite(landform, water, { woods, hills });
            return `${site.vegetation.toFixed(2)}/${site.relief.toFixed(2)}`;
          })
          .join(' '),
      )
      .join(' | ');
  const flat =
    '0.07/0.00 0.07/0.12 0.07/0.32 | 0.15/0.00 0.15/0.12 0.15/0.32 | 0.24/0.00 0.24/0.12 0.24/0.32';
  const hilly =
    '0.15/0.22 0.15/0.42 0.15/0.62 | 0.30/0.22 0.30/0.42 0.30/0.62 | 0.48/0.22 0.48/0.42 0.48/0.62';
  for (const water of ['none', 'river', 'lake'] as const) {
    expect(of('plain', water)).toBe(flat);
    expect(of('hills', water)).toBe(hilly);
  }
  expect(of('valley', 'river')).toBe(
    '0.15/0.25 0.15/0.45 0.15/0.65 | 0.30/0.25 0.30/0.45 0.30/0.65 | 0.48/0.25 0.48/0.45 0.48/0.65',
  );
});
