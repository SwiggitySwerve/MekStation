import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { readRecipe, recipeText } from '../recipe';
import { TRIAL_SITES } from '../trialSites';

const RECIPE: IBattlefieldRecipe = {
  site: {
    ...TRIAL_SITES.valley!.river!,
    sources: { climate: 'planet', water: 'drawn' },
  },
  seed: 4294967295,
  radius: 12,
  generatorVersion: 1,
};

const textOf = (value: unknown) =>
  `mekmap1-${Buffer.from(JSON.stringify(value)).toString('base64url')}`;

const BROKEN = { error: 'This is not a map code.' };
const OTHER = {
  error:
    'This map code was made by another version of the map generator. It cannot be drawn here.',
};

it('writes the four keys in the order of the contract, and reads them back', () => {
  const { site, seed, radius, generatorVersion } = RECIPE;
  const text = recipeText({ generatorVersion, radius, seed, site });
  expect(text).toBe(textOf({ site, seed, radius, generatorVersion }));
  expect(readRecipe(text)).toEqual({ recipe: RECIPE });
});

it.each([
  ['empty text', ''],
  ['another prefix', textOf(RECIPE).replace('mekmap1-', 'mekmap2-')],
  ['text that is not base64', 'mekmap1-%%%'],
  ['text that is not JSON', 'mekmap1-bm90IGpzb24'],
  ['a cut code', textOf(RECIPE).slice(0, -9)],
  ['JSON null', textOf(null)],
  ['an unknown field', textOf({ ...RECIPE, extra: 1 })],
  [
    'an unknown site field',
    textOf({ ...RECIPE, site: { ...RECIPE.site, x: 1 } }),
  ],
  ['a missing site field', textOf({ ...RECIPE, site: {} })],
  ['a radius not offered', textOf({ ...RECIPE, radius: 9 })],
  ['a seed too large', textOf({ ...RECIPE, seed: 4294967296 })],
])('refuses %s', (_, text) => {
  expect(readRecipe(text)).toEqual(BROKEN);
});

it('says when another version of the generator made the code', () => {
  expect(readRecipe(textOf({ ...RECIPE, generatorVersion: 2 }))).toEqual(OTHER);
  expect(readRecipe(textOf({ generatorVersion: 2, place: 'x' }))).toEqual(
    OTHER,
  );
});
