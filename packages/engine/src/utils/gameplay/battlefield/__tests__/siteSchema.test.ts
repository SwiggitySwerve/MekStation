import type { IBattleSite } from '@/types/campaign/ContractBattle';

import { siteProfile } from '../climate';
import { battleSiteSchema } from '../siteSchema';
import { siteTitle } from '../siteWords';

const SITE: IBattleSite = {
  profile: siteProfile(undefined, 1, {}, 8),
  seed: 0xffffffff,
  siteNumber: 0,
  generatorVersion: 1,
};
const isRead = (value: unknown) => battleSiteSchema.safeParse(value).success;

it('reads a stored site of any version of the generator', () => {
  expect(isRead(JSON.parse(JSON.stringify(SITE)))).toBe(true);
  expect(isRead({ ...SITE, generatorVersion: 7 })).toBe(true);
});

it.each([
  ['nothing', undefined],
  ['null', null],
  ['a text', 'temperate hills'],
  ['no profile', { ...SITE, profile: undefined }],
  ['a missing value', { ...SITE, profile: { ...SITE.profile, celsius: null } }],
  [
    'an unknown landform',
    { ...SITE, profile: { ...SITE.profile, landform: 'fjord' } },
  ],
  ['a map number too large', { ...SITE, seed: 0x100000000 }],
  ['a site number that is none', { ...SITE, siteNumber: 1.5 }],
  ['no version', { ...SITE, generatorVersion: 0 }],
])('refuses %s', (_, value) => {
  expect(isRead(value)).toBe(false);
});

it('names a site by its climate, landform, water and settlement', () => {
  const at = (change: Partial<IBattleSite['profile']>) =>
    siteTitle({ ...SITE.profile, settlement: 'none', ...change });
  expect(at({ climate: 'temperate', landform: 'hills', water: 'river' })).toBe(
    'Temperate Hills, River',
  );
  expect(
    at({
      climate: 'temperate',
      landform: 'hills',
      water: 'river',
      settlement: 'town',
    }),
  ).toBe('Temperate Hills, River, Town');
  expect(
    at({ climate: 'airless', landform: 'crater_field', water: 'none' }),
  ).toBe('Airless Crater Field');
  expect(
    at({ climate: 'frozen', landform: 'plain', water: 'frozen_lake' }),
  ).toBe('Frozen Plain, Frozen Lake');
});
