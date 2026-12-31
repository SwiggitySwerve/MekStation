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

const withCover = (count: number, terrain: string) => ({
  ...RECIPE,
  site: {
    ...RECIPE.site,
    groundCover: Array.from({ length: count }, () => ({ terrain, share: 0 })),
  },
});

const BROKEN = {
  error: 'This is not a complete map code. Paste all of it, from mekmap1- on.',
};
const OTHER = {
  error:
    'This map code was made by another version of the map generator. It cannot be drawn here.',
};

it('writes the four keys in the order of the contract, and reads them back', () => {
  const { site, seed, radius, generatorVersion } = RECIPE;
  const text = recipeText({ generatorVersion, radius, seed, site });
  const json = Buffer.from(text.slice(8), 'base64url').toString();
  expect(Object.keys(JSON.parse(json))).toEqual([
    'site',
    'seed',
    'radius',
    'generatorVersion',
  ]);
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
  ['too much ground cover', textOf(withCover(21, 'rough'))],
  ['water as ground cover', textOf(withCover(1, 'water'))],
  ['a building as ground cover', textOf(withCover(1, 'building'))],
  ['a bridge as ground cover', textOf(withCover(1, 'bridge'))],
])('refuses %s', (_, text) => {
  expect(readRecipe(text)).toEqual(BROKEN);
});

it('says when another version of the generator made the code', () => {
  expect(readRecipe(textOf({ ...RECIPE, generatorVersion: 2 }))).toEqual(OTHER);
  expect(readRecipe(textOf({ generatorVersion: 2, place: 'x' }))).toEqual(
    OTHER,
  );
});

it('reads 20 entries of ground cover', () => {
  expect(readRecipe(textOf(withCover(20, 'rough')))).toHaveProperty('recipe');
});

it.each([
  ['coast', 'river', 'a coast with a river'],
  ['valley', 'lake', 'a valley with a lake'],
  ['valley', 'none', 'a valley without water'],
  ['crater_field', 'dry_bed', 'a crater field with a dry bed'],
])('refuses %s with %s, which is not offered', (landform, water, words) => {
  const site = { ...RECIPE.site, landform, water };
  expect(readRecipe(textOf({ ...RECIPE, site }))).toEqual({
    error: `This map code asks for ${words}, which cannot be made yet.`,
  });
});

it('refuses a settlement the site is not offered with', () => {
  const site = { ...RECIPE.site, settlement: 'village' };
  expect(readRecipe(textOf({ ...RECIPE, site }))).toEqual({
    error: 'This map code asks for a village, which cannot be made yet.',
  });
});

it('reads the code of a town', () => {
  const recipe = {
    ...RECIPE,
    site: { ...RECIPE.site, settlement: 'town' as const },
  };
  expect(readRecipe(recipeText(recipe))).toEqual({ recipe });
});

it('writes one code for equal recipes, in whatever order their values stand', () => {
  const { landform, ...others } = RECIPE.site;
  const turned = {
    ...RECIPE,
    site: {
      ...others,
      landform,
      sources: { water: 'drawn', climate: 'planet' } as const,
    },
  };
  expect(recipeText(turned)).toBe(recipeText(RECIPE));
});
