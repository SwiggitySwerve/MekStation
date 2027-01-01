import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type {
  IClimateFacts,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';

import { LANDFORMS, SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { siteProfile } from '../climate';
import { GENERATOR_VERSION, generateBattlefield } from '../generate';
import { canMake } from '../pairs';
import { battlefieldRecipeSchema, readRecipe, recipeText } from '../recipe';
import {
  changeSite,
  choiceOptions,
  firstRecipe,
  numberedMap,
  readSite,
  withWorks,
} from '../siteChoice';

/** A hot world with seas and forests. */
const HOT_SPRINGS: IClimateFacts = {
  id: 'hot-springs',
  gravity: 1,
  celsius: 45,
  water: 60,
  life: 'mammals',
  kind: 'terrestrial',
  population: 6_000_000,
};
const MOON: IClimateFacts = {
  id: 'a-moon',
  pressure: 'vacuum',
  celsius: -20,
  water: 0,
  life: 'none',
  kind: 'terrestrial',
};
const THARKAD: IClimateFacts = {
  ...HOT_SPRINGS,
  id: 'tharkad',
  celsius: 20,
  water: 80,
};

const FIRST = firstRecipe({
  climate: 'temperate',
  landform: 'valley',
  water: 'river',
});
const made = (
  choices: SiteChoices,
  seed = 1,
  facts?: IClimateFacts,
  radius: IBattlefieldRecipe['radius'] = 8,
): IBattlefieldRecipe => ({
  site: siteProfile(facts, seed, choices, radius),
  seed,
  radius,
  generatorVersion: GENERATOR_VERSION,
});
/** A site of before these rules: nothing says where its values come from. */
const OLD: IBattlefieldRecipe = {
  ...FIRST,
  site: { ...FIRST.site, celsius: 15, relief: 0.45, sources: {} },
};
const reasonOf = (
  key: 'climate' | 'landform' | 'water',
  value: string,
  choices: SiteChoices,
  facts?: IClimateFacts,
) =>
  choiceOptions(choices, 8, facts)[key].find((entry) => entry.value === value)!
    .reason;

describe('reading a site', () => {
  it('finds what was chosen in the sources, and usual woods and hills', () => {
    expect(readSite({ recipe: made({ water: 'lake' }, 7) })).toEqual({
      choices: { water: 'lake' },
      levels: { woods: 'usual', hills: 'usual' },
    });
  });

  it('does not take a drawn value for a choice', () => {
    expect(readSite({ recipe: made({}, 7) }).choices).toEqual({});
  });

  it('finds the woods and hills that make the site, through a code too', () => {
    const { recipe } = changeSite({ recipe: FIRST }, undefined, {
      levels: { woods: 'more', hills: 'less' },
    });
    const read = readRecipe(recipeText(recipe));
    if ('error' in read) throw new Error(read.error);
    expect(readSite({ recipe: read.recipe }).levels).toEqual({
      woods: 'more',
      hills: 'less',
    });
    // The stored setup's keys come in another order.
    const stored = battlefieldRecipeSchema.parse(recipe);
    expect(readSite({ recipe: stored }).levels).toBeDefined();
  });

  it('has no levels for a site these rules do not make', () => {
    expect(readSite({ recipe: OLD }).levels).toBeUndefined();
    // A planet's site is not made without its facts.
    const there = made({}, 3, THARKAD);
    expect(readSite({ recipe: there }, THARKAD).levels).toBeDefined();
    expect(readSite({ recipe: there }).levels).toBeUndefined();
    expect(readSite({ recipe: there }, HOT_SPRINGS).levels).toBeUndefined();
  });
});

describe('another number', () => {
  it('is another site with the same choices, woods and hills', () => {
    const start = changeSite({ recipe: FIRST }, undefined, {
      levels: { woods: 'more' },
      choices: { landform: undefined },
    });
    const numbers = Array.from({ length: 12 }, (_, i) => i + 1).map((seed) =>
      numberedMap(start, seed),
    );
    for (const map of numbers) {
      expect(map.recipe.site.climate).toBe('temperate');
      expect(map.recipe.site.water).toBe('river');
      expect(readSite(map).levels!.woods).toBe('more');
    }
    expect(
      new Set(numbers.map(({ recipe }) => recipe.site.landform)).size,
    ).toBeGreaterThan(2);
    // And back: the number is the site.
    expect(numberedMap(numbers[11]!, 1)).toEqual(numbers[0]);
  });

  it('is another place of the same planet', () => {
    const place = { system: 'hot-springs', date: '3025-01-01' };
    const recipe = made({}, 1, HOT_SPRINGS);
    expect(numberedMap({ recipe, place }, 9, HOT_SPRINGS)).toEqual({
      recipe: made({}, 9, HOT_SPRINGS),
      place,
    });
  });

  it('changes only the seed of a site that is kept as it is', () => {
    expect(numberedMap({ recipe: OLD }, 9)).toEqual({
      recipe: { ...OLD, seed: 9 },
    });
  });

  it('keeps a locked value that was drawn', () => {
    const recipe = made({}, 1);
    for (let seed = 2; seed < 12; seed++)
      expect(
        numberedMap({ recipe }, seed, undefined, ['landform']).recipe.site
          .landform,
      ).toBe(recipe.site.landform);
  });
});

describe('the levels chosen', () => {
  const MORE = { woods: 'more', hills: 'usual' } as const;
  const more = changeSite({ recipe: FIRST }, undefined, { levels: MORE });

  it('outlast a climate in which nothing grows', () => {
    const bare = changeSite(more, undefined, {
      choices: { climate: 'scorched' },
    });
    expect(bare.recipe.site.vegetation).toBe(0);
    expect(readSite(bare).levels).toEqual(MORE);
    const back = changeSite(bare, undefined, {
      choices: { climate: 'temperate' },
    });
    // The heat took the valley and its river; with them it is the map of before.
    expect(
      changeSite(back, undefined, {
        choices: { landform: 'valley', water: 'river' },
      }).recipe,
    ).toEqual(more.recipe);
  });

  it('outlast a number whose place is bare', () => {
    const start = changeSite(more, undefined, {
      choices: { climate: undefined, landform: undefined, water: undefined },
    });
    const maps = Array.from({ length: 40 }, (_, i) =>
      numberedMap(start, i + 2),
    );
    const bare = maps.find(({ recipe }) => recipe.site.vegetation === 0)!;
    for (const { recipe } of maps)
      expect(numberedMap(bare, recipe.seed).recipe).toEqual(recipe);
  });

  it('are read from the site where they do not make it, or are not told', () => {
    const told = { woods: 'less', hills: 'less' } as const;
    expect(readSite({ recipe: more.recipe, levels: told }).levels).toEqual(
      MORE,
    );
    expect(readSite({ recipe: more.recipe }).levels).toEqual(MORE);
    expect(readSite({ recipe: OLD, levels: told }).levels).toBeUndefined();
  });

  it('are not told where both are usual', () => {
    expect(changeSite(more, undefined, { levels: { woods: 'usual' } })).toEqual(
      { recipe: FIRST, dropped: [] },
    );
  });
});

describe('what can be chosen', () => {
  it('leaves out what cannot be made and gives reasons by the stronger choices', () => {
    const { landform, settlement } = choiceOptions({}, 8);
    expect(landform.map((entry) => entry.value)).toEqual(
      LANDFORMS.filter((one) => canMake(one)),
    );
    expect(settlement.map((entry) => entry.value)).toEqual([
      'none',
      'farmland',
      'village',
      'town',
    ]);
    expect(reasonOf('water', 'lake', { climate: 'frozen' })).toBe(
      'Lakes freeze below 0 °C.',
    );
    expect(reasonOf('water', 'lake', { landform: 'valley' })).toBe(
      'A valley cannot have a lake.',
    );
  });

  it('lets a stronger choice be made over a weaker one', () => {
    expect(reasonOf('climate', 'frozen', { water: 'lake' })).toBeUndefined();
    expect(reasonOf('landform', 'valley', { water: 'lake' })).toBeUndefined();
  });

  it('does not offer what a locked weaker choice rules out', () => {
    const { climate } = choiceOptions({ water: 'lake' }, 8, undefined, [
      'water',
    ]);
    expect(climate.find(({ value }) => value === 'frozen')!.reason).toBe(
      'Lakes freeze below 0 °C.',
    );
  });

  it('says what a hot world, a mild one and an airless moon do not have', () => {
    expect(reasonOf('climate', 'frozen', {}, HOT_SPRINGS)).toBe(
      'This world has no frozen climate.',
    );
    expect(reasonOf('climate', 'airless', {}, THARKAD)).toBe(
      'This world has no airless climate.',
    );
    expect(reasonOf('climate', 'cold', {}, THARKAD)).toBeUndefined();
    expect(reasonOf('water', 'river', {}, MOON)).toBe(
      'There is no water without air.',
    );
    expect(reasonOf('water', 'none', {}, MOON)).toBeUndefined();
  });

  it('refuses exactly the entries with a reason', () => {
    for (const facts of [undefined, HOT_SPRINGS, MOON, THARKAD])
      for (const choices of [
        {},
        { climate: 'cold' },
        { landform: 'valley' },
      ] as SiteChoices[]) {
        const start = changeSite({ recipe: made({}, 1, facts) }, facts, {
          choices,
        });
        if (start.refused) continue;
        const { choices: fixed } = readSite({ recipe: start.recipe }, facts);
        const options = choiceOptions(fixed, 8, facts);
        for (const key of ['climate', 'landform', 'water'] as const)
          for (const { value, reason } of options[key]) {
            const next = changeSite(start, facts, {
              choices: { [key]: value },
            });
            if (reason === undefined) {
              expect(next.refused).toBeUndefined();
              expect(next.recipe.site[key]).toBe(value);
            }
          }
      }
  });
});

describe('changing one choice', () => {
  it('keeps the others that are still allowed', () => {
    const { recipe, dropped } = changeSite({ recipe: FIRST }, undefined, {
      choices: { climate: 'tropical' },
    });
    expect(dropped).toEqual([]);
    expect(readSite({ recipe: recipe }).choices).toEqual({
      climate: 'tropical',
      landform: 'valley',
      water: 'river',
    });
  });

  it('gives up the one the climate forbids, and says why', () => {
    const { recipe, dropped } = changeSite({ recipe: FIRST }, undefined, {
      choices: { climate: 'frozen' },
    });
    expect(dropped).toEqual([
      { key: 'water', value: 'river', reason: 'Rivers freeze below 0 °C.' },
    ]);
    expect(readSite({ recipe: recipe }).choices).toEqual({
      climate: 'frozen',
      landform: 'valley',
    });
    expect(recipe.site.sources.water).toBe('drawn');
  });

  it('gives up the water before the landform where either would do', () => {
    // On a hot world of seas a valley has water, and a dry bed is on a plain.
    const facts = { ...HOT_SPRINGS, celsius: 80, water: 100 };
    const dry = made({ landform: 'valley', water: 'dry_bed' });
    for (const gone of ['landform', 'water'] as const)
      expect(
        changeSite({ recipe: dry }, undefined, {
          world: { facts },
          choices: { [gone]: undefined },
        }).dropped,
      ).toEqual([]);
    const { dropped } = changeSite({ recipe: dry }, undefined, {
      world: { facts },
    });
    expect(dropped.map(({ key }) => key)).toEqual(['water']);
  });

  it('never gives up the one just chosen, nor a locked one', () => {
    const start = made({ climate: 'frozen' });
    const lake = changeSite({ recipe: start }, undefined, {
      choices: { water: 'lake' },
    });
    expect(lake.dropped.map(({ key }) => key)).toEqual(['climate']);
    expect(lake.recipe.site.water).toBe('lake');
    const held = changeSite(
      { recipe: start },
      undefined,
      { choices: { water: 'lake' } },
      ['climate'],
    );
    expect(held).toEqual({
      recipe: start,
      dropped: [],
      refused: 'Lakes freeze below 0 °C.',
    });
  });

  it('gives up what the next planet does not have', () => {
    const { recipe, dropped } = changeSite({ recipe: FIRST }, undefined, {
      world: { facts: MOON },
    });
    // A moon has neither the climate nor the river, and no valley.
    expect(dropped.map(({ key }) => key)).toEqual([
      'water',
      'landform',
      'climate',
    ]);
    expect(dropped.at(-1)!.reason).toBe('This world has no temperate climate.');
    expect(recipe).toEqual(made({}, 1, MOON));
    const back = changeSite({ recipe }, MOON, { world: {} });
    expect(back.recipe).toEqual(made({}, 1));
  });

  it('takes Any as no choice', () => {
    const { recipe } = changeSite({ recipe: FIRST }, undefined, {
      choices: { water: undefined },
    });
    expect(readSite({ recipe: recipe }).choices).not.toHaveProperty('water');
    expect(recipe.site.sources.water).toBe('drawn');
  });

  it('keeps woods and hills with another choice, and the choices with them', () => {
    const more = changeSite({ recipe: FIRST }, undefined, {
      levels: { woods: 'more' },
    });
    const both = changeSite(more, undefined, {
      levels: { hills: 'less' },
    });
    const { recipe } = changeSite(both, undefined, {
      choices: { landform: 'hills' },
    });
    expect(readSite({ recipe: recipe })).toEqual({
      choices: { climate: 'temperate', landform: 'hills', water: 'river' },
      levels: { woods: 'more', hills: 'less' },
    });
  });
});

describe('a site that is kept as it is', () => {
  it('gives up a settlement that cannot stand on the new size', () => {
    const town = { ...OLD, site: { ...OLD.site, settlement: 'town' } } as const;
    const long = changeSite({ recipe: town }, undefined, {
      size: RECTANGLE_SIZES.long,
    });
    expect(long.recipe.site.settlement).toBe('none');
    expect(long.dropped).toMatchObject([{ key: 'settlement', value: 'town' }]);
    expect(generateBattlefield(long.recipe).ok).toBe(true);
  });

  it('keeps its values as choices once one is changed', () => {
    const { recipe } = changeSite({ recipe: OLD }, undefined, {
      choices: { landform: 'hills' },
    });
    expect(recipe).toEqual(
      made({ climate: 'temperate', landform: 'hills', water: 'river' }),
    );
    const woods = changeSite({ recipe: OLD }, undefined, {
      levels: { woods: 'more' },
    });
    expect(readSite({ recipe: woods.recipe })).toEqual({
      choices: { climate: 'temperate', landform: 'valley', water: 'river' },
      levels: { woods: 'more', hills: 'usual' },
    });
  });

  it('stays as it is on a map of another size', () => {
    expect(
      changeSite({ recipe: OLD }, undefined, {
        size: { radius: 12 },
      }).recipe,
    ).toEqual({
      ...OLD,
      radius: 12,
    });
  });
});

describe('works', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  const walled = withWorks({ recipe: FIRST }, works);

  it('are in the recipe of a map that can have them, and can be taken away', () => {
    expect(walled).toStrictEqual({ recipe: { ...FIRST, works } });
    expect(withWorks(walled)).toStrictEqual({ recipe: FIRST });
  });

  it('go along with another number, size, landform and level', () => {
    // The site of number 4 has no settlement, beside which there is less room.
    expect(numberedMap(walled, 4).recipe).toEqual({
      ...numberedMap({ recipe: FIRST }, 4).recipe,
      works,
    });
    for (const change of [
      { size: { radius: 12 } },
      { choices: { landform: 'plain' } },
      { levels: { woods: 'more' } },
    ] as const)
      expect(changeSite(walled, undefined, change).recipe).toEqual({
        ...changeSite({ recipe: FIRST }, undefined, change).recipe,
        works,
      });
    const old = withWorks({ recipe: OLD }, works);
    expect(numberedMap(old, 4).recipe.works).toEqual(works);
    expect(
      changeSite(old, undefined, { size: { radius: 12 } }).recipe.works,
    ).toEqual(works);
  });

  it('wait beside the recipe where the map can have none', () => {
    const start = withWorks({ recipe: made({}) }, works);
    const maps = Array.from({ length: 30 }, (_, i) =>
      numberedMap(start, i + 2),
    );
    const bare = maps.find((map) => map.works)!;
    expect(bare.recipe).not.toHaveProperty('works');
    expect(readRecipe(recipeText(bare.recipe))).toHaveProperty('recipe');
    const back = maps.find((map) => map.recipe.works)!;
    expect(numberedMap(bare, back.recipe.seed)).toEqual(back);
    const tiny = changeSite(walled, undefined, { size: { radius: 5 } });
    expect(tiny).toMatchObject({ works, dropped: [] });
    expect(tiny.recipe).not.toHaveProperty('works');
    expect(changeSite(tiny, undefined, { size: { radius: 8 } }).recipe).toEqual(
      walled.recipe,
    );
  });

  it('wait beside the recipe of a long map, and keep its size', () => {
    const long = changeSite(walled, undefined, { size: RECTANGLE_SIZES.long });
    expect(long).toMatchObject({ works, dropped: [] });
    expect(long.recipe).not.toHaveProperty('works');
    expect(long.recipe).toMatchObject(RECTANGLE_SIZES.long);
    expect(numberedMap(long, 9)).toMatchObject({
      works,
      recipe: RECTANGLE_SIZES.long,
    });
    expect(changeSite(long, undefined, { size: { radius: 8 } }).recipe).toEqual(
      walled.recipe,
    );
  });
});

describe('a landform that needs room', () => {
  it.each([
    ['coast', 'A coast needs a map of radius 8 or more.'],
    ['islands', 'Islands need a map of radius 8 or more.'],
  ] as const)(
    'gives up %s for a tiny map, and says why',
    (landform, reason) => {
      const recipe = firstRecipe({ landform, water: 'sea' });
      const { recipe: tiny, dropped } = changeSite({ recipe }, undefined, {
        size: { radius: 5 },
      });
      expect(tiny.radius).toBe(5);
      expect(tiny.site.landform).not.toBe(landform);
      expect(dropped).toContainEqual({
        key: 'landform',
        value: landform,
        reason,
      });
      const offered = choiceOptions({}, 5).landform;
      expect(offered.find(({ value }) => value === landform)?.reason).toBe(
        reason,
      );
    },
  );
});

describe('a long map', () => {
  const { long: LONG } = RECTANGLE_SIZES;
  const ONLY_VALLEY = 'A long map can only be a valley so far.';

  it('is drawn as a valley under every number, and keeps its shape', () => {
    const open = changeSite({ recipe: FIRST }, undefined, {
      choices: { climate: undefined, landform: undefined, water: undefined },
      size: LONG,
    });
    for (let seed = 1; seed < 40; seed++) {
      const { recipe } = numberedMap(open, seed);
      expect(recipe).toMatchObject({ ...LONG, site: { landform: 'valley' } });
      expect(readSite({ recipe }).levels).toBeDefined();
    }
  });

  it('gives up what it cannot have, and a hexagon takes its place again', () => {
    const long = changeSite(
      { recipe: made({ landform: 'hills' }) },
      undefined,
      {
        size: LONG,
      },
    );
    expect(long.dropped).toEqual([
      { key: 'landform', value: 'hills', reason: ONLY_VALLEY },
    ]);
    const { recipe } = changeSite(long, undefined, { size: { radius: 12 } });
    expect(recipe.radius).toBe(12);
    expect('halfWidth' in recipe).toBe(false);
  });

  it('is refused, and nothing changed, where the landform is locked', () => {
    const recipe = made({ landform: 'hills' });
    const { refused, ...kept } = changeSite(
      { recipe },
      undefined,
      { size: LONG },
      ['landform'],
    );
    expect(refused).toBe(ONLY_VALLEY);
    expect(kept.recipe).toEqual(recipe);
  });

  it('has a reason for each other landform in every climate', () => {
    for (const climate of SITE_CLIMATES)
      for (const { value, reason } of choiceOptions({ climate }, LONG).landform)
        if (value !== 'valley') expect(reason).toBeTruthy();
  });
});
