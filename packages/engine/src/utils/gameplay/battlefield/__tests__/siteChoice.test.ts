import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type {
  IClimateFacts,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';

import { siteProfile } from '../climate';
import { GENERATOR_VERSION } from '../generate';
import { battlefieldRecipeSchema, readRecipe, recipeText } from '../recipe';
import {
  changeSite,
  choiceOptions,
  firstRecipe,
  numberedRecipe,
  readSite,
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
    expect(readSite(made({ water: 'lake' }, 7))).toEqual({
      choices: { water: 'lake' },
      levels: { woods: 'usual', hills: 'usual' },
    });
  });

  it('does not take a drawn value for a choice', () => {
    expect(readSite(made({}, 7)).choices).toEqual({});
  });

  it('finds the woods and hills that make the site, through a code too', () => {
    const { recipe } = changeSite(FIRST, undefined, {
      levels: { woods: 'more', hills: 'less' },
    });
    const read = readRecipe(recipeText(recipe));
    if ('error' in read) throw new Error(read.error);
    expect(readSite(read.recipe).levels).toEqual({
      woods: 'more',
      hills: 'less',
    });
    // The stored setup's keys come in another order.
    const stored = battlefieldRecipeSchema.parse(recipe);
    expect(readSite(stored).levels).toBeDefined();
  });

  it('has no levels for a site these rules do not make', () => {
    expect(readSite(OLD).levels).toBeUndefined();
    // A planet's site is not made without its facts.
    const there = made({}, 3, THARKAD);
    expect(readSite(there, THARKAD).levels).toBeDefined();
    expect(readSite(there).levels).toBeUndefined();
    expect(readSite(there, HOT_SPRINGS).levels).toBeUndefined();
  });
});

describe('another number', () => {
  it('is another site with the same choices, woods and hills', () => {
    const { recipe } = changeSite(FIRST, undefined, {
      levels: { woods: 'more' },
      choices: { landform: undefined },
    });
    const numbers = Array.from({ length: 12 }, (_, i) => i + 1).map((seed) =>
      numberedRecipe(recipe, seed),
    );
    for (const { site, seed } of numbers) {
      expect(site.climate).toBe('temperate');
      expect(site.water).toBe('river');
      expect(readSite(numbers[seed - 1]!).levels!.woods).toBe('more');
    }
    expect(new Set(numbers.map(({ site }) => site.landform)).size).toBe(3);
    // And back: the number is the site.
    expect(numberedRecipe(numbers[11]!, 1)).toEqual(numbers[0]);
  });

  it('is another place of the same planet', () => {
    const there = made({}, 1, HOT_SPRINGS);
    expect(numberedRecipe(there, 9, HOT_SPRINGS)).toEqual(
      made({}, 9, HOT_SPRINGS),
    );
  });

  it('changes only the seed of a site that is kept as it is', () => {
    expect(numberedRecipe(OLD, 9)).toEqual({ ...OLD, seed: 9 });
  });

  it('keeps a locked value that was drawn', () => {
    const start = made({}, 1);
    for (let seed = 2; seed < 12; seed++)
      expect(
        numberedRecipe(start, seed, undefined, ['landform']).site.landform,
      ).toBe(start.site.landform);
  });
});

describe('what can be chosen', () => {
  it('leaves out what cannot be made and gives reasons by the stronger choices', () => {
    const { landform, settlement } = choiceOptions({}, 8);
    expect(landform.map((entry) => entry.value)).toEqual([
      'plain',
      'hills',
      'valley',
    ]);
    expect(settlement).toEqual([{ value: 'none' }]);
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
        const start = changeSite(made({}, 1, facts), facts, { choices });
        if (start.refused) continue;
        const { choices: fixed } = readSite(start.recipe, facts);
        const options = choiceOptions(fixed, 8, facts);
        for (const key of ['climate', 'landform', 'water'] as const)
          for (const { value, reason } of options[key]) {
            const next = changeSite(start.recipe, facts, {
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
    const { recipe, dropped } = changeSite(FIRST, undefined, {
      choices: { climate: 'tropical' },
    });
    expect(dropped).toEqual([]);
    expect(readSite(recipe).choices).toEqual({
      climate: 'tropical',
      landform: 'valley',
      water: 'river',
    });
  });

  it('gives up the one the climate forbids, and says why', () => {
    const { recipe, dropped } = changeSite(FIRST, undefined, {
      choices: { climate: 'frozen' },
    });
    expect(dropped).toEqual([
      { key: 'water', value: 'river', reason: 'Rivers freeze below 0 °C.' },
    ]);
    expect(readSite(recipe).choices).toEqual({
      climate: 'frozen',
      landform: 'valley',
    });
    expect(recipe.site.sources.water).toBe('drawn');
  });

  it('gives up the water before the landform where either would do', () => {
    const { dropped } = changeSite(
      made({ landform: 'plain', water: 'lake' }),
      undefined,
      { choices: { landform: 'valley' } },
    );
    expect(dropped.map(({ key }) => key)).toEqual(['water']);
  });

  it('never gives up the one just chosen, nor a locked one', () => {
    const start = made({ climate: 'frozen' });
    const lake = changeSite(start, undefined, { choices: { water: 'lake' } });
    expect(lake.dropped.map(({ key }) => key)).toEqual(['climate']);
    expect(lake.recipe.site.water).toBe('lake');
    const held = changeSite(start, undefined, { choices: { water: 'lake' } }, [
      'climate',
    ]);
    expect(held).toEqual({
      recipe: start,
      dropped: [],
      refused: 'Lakes freeze below 0 °C.',
    });
  });

  it('gives up what the next planet does not have', () => {
    const { recipe, dropped } = changeSite(FIRST, undefined, {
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
    const back = changeSite(recipe, MOON, { world: {} });
    expect(back.recipe).toEqual(made({}, 1));
  });

  it('takes Any as no choice', () => {
    const { recipe } = changeSite(FIRST, undefined, {
      choices: { water: undefined },
    });
    expect(readSite(recipe).choices).not.toHaveProperty('water');
    expect(recipe.site.sources.water).toBe('drawn');
  });

  it('keeps woods and hills with another choice, and the choices with them', () => {
    const more = changeSite(FIRST, undefined, { levels: { woods: 'more' } });
    const both = changeSite(more.recipe, undefined, {
      levels: { hills: 'less' },
    });
    const { recipe } = changeSite(both.recipe, undefined, {
      choices: { landform: 'hills' },
    });
    expect(readSite(recipe)).toEqual({
      choices: { climate: 'temperate', landform: 'hills', water: 'river' },
      levels: { woods: 'more', hills: 'less' },
    });
  });
});

describe('a site that is kept as it is', () => {
  it('keeps its values as choices once one is changed', () => {
    const { recipe } = changeSite(OLD, undefined, {
      choices: { landform: 'hills' },
    });
    expect(recipe).toEqual(
      made({ climate: 'temperate', landform: 'hills', water: 'river' }),
    );
    const woods = changeSite(OLD, undefined, { levels: { woods: 'more' } });
    expect(readSite(woods.recipe)).toEqual({
      choices: { climate: 'temperate', landform: 'valley', water: 'river' },
      levels: { woods: 'more', hills: 'usual' },
    });
  });

  it('stays as it is on a map of another size', () => {
    expect(changeSite(OLD, undefined, { radius: 12 }).recipe).toEqual({
      ...OLD,
      radius: 12,
    });
  });
});
