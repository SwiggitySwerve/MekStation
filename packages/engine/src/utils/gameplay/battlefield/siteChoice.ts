/**
 * The choices behind a map's site, and what becomes of them when one changes.
 * Nothing stores them: the site says in `sources` what was chosen, and its
 * woods and hills are found by making the site anew. The map number is the
 * number of the site too, so another number is another place.
 *
 * Of two choices that clash the stronger stays: climate, landform, water,
 * settlement. So a list has a reason only for what the world, the size and the
 * stronger choices rule out, and a stronger choice drops a weaker one.
 *
 * A site these rules do not make (`readSite` finds no levels: a site of before
 * them, or a planet's whose facts are not known) is kept as it is until the
 * player changes one of its choices.
 */
import type {
  BattlefieldRadius,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type {
  IClimateFacts,
  ISiteOptions,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { choicesRefusal, siteOptions, siteProfile } from './climate';
import { GENERATOR_VERSION } from './generate';
import { SITE_LEVELS, type SiteLevel, withLevels } from './levels';
import { recipeText } from './recipe';

/** The choices offered, the strongest first. */
export const CHOICE_KEYS = [
  'climate',
  'landform',
  'water',
  'settlement',
] as const;
export type ChoiceKey = (typeof CHOICE_KEYS)[number];

export interface ISiteLevels {
  readonly woods: SiteLevel;
  readonly hills: SiteLevel;
}
const USUAL: ISiteLevels = { woods: 'usual', hills: 'usual' };
/** Usual first: where nothing grows every choice of woods makes the same. */
const LEVELS_TRIED: readonly SiteLevel[] = [
  'usual',
  ...SITE_LEVELS.filter((level) => level !== 'usual'),
];

export interface IReadSite {
  readonly choices: SiteChoices;
  /** Absent: the site is not one these rules make. */
  readonly levels?: ISiteLevels;
}

/** Those of `choices` whose key passes. */
const only = (
  choices: SiteChoices,
  wanted: (key: ChoiceKey) => boolean,
): SiteChoices =>
  Object.fromEntries(
    CHOICE_KEYS.filter((key) => choices[key] !== undefined && wanted(key)).map(
      (key) => [key, choices[key]],
    ),
  );

/** What the player fixed about the site of `recipe`, on the world of `facts`. */
export function readSite(
  recipe: IBattlefieldRecipe,
  facts?: IClimateFacts,
): IReadSite {
  const { site, seed, radius } = recipe;
  const choices = only(site, (key) => site.sources[key] === 'choice');
  // A code may ask for what no choice gives.
  if (choicesRefusal(choices, radius, facts)) return { choices };
  const usual = siteProfile(facts, seed, choices, radius);
  const made = (levels: ISiteLevels) => withLevels(usual, levels);
  const levels = {
    woods: LEVELS_TRIED.find(
      (woods) => made({ ...USUAL, woods }).vegetation === site.vegetation,
    ),
    hills: LEVELS_TRIED.find(
      (hills) => made({ ...USUAL, hills }).relief === site.relief,
    ),
  };
  const { woods, hills } = levels;
  return woods &&
    hills &&
    recipeText({ ...recipe, site: made({ woods, hills }) }) ===
      recipeText(recipe)
    ? { choices, levels: { woods, hills } }
    : { choices };
}

/** All that decides a map but its planet. */
interface IAsked {
  readonly choices: SiteChoices;
  readonly levels: ISiteLevels;
  readonly seed: number;
  readonly radius: BattlefieldRadius;
}

const recipeOf = (
  { choices, levels, seed, radius }: IAsked,
  facts?: IClimateFacts,
): IBattlefieldRecipe => ({
  site: withLevels(siteProfile(facts, seed, choices, radius), levels),
  seed,
  radius,
  generatorVersion: GENERATOR_VERSION,
});

/** Map number 1 of these choices, small and without a planet. */
export const firstRecipe = (choices: SiteChoices): IBattlefieldRecipe =>
  recipeOf({ choices, levels: USUAL, seed: 1, radius: 8 });

/** The choices with the value of every locked key, drawn ones too. */
const withLocked = (
  choices: SiteChoices,
  site: ISiteProfile,
  locked: readonly ChoiceKey[],
): SiteChoices => ({
  ...choices,
  ...only(site, (key) => locked.includes(key)),
});

/** The map of another number: its own site of the same choices. */
export function numberedRecipe(
  recipe: IBattlefieldRecipe,
  seed: number,
  facts?: IClimateFacts,
  locked: readonly ChoiceKey[] = [],
): IBattlefieldRecipe {
  if (seed === recipe.seed) return recipe;
  const { choices, levels } = readSite(recipe, facts);
  return levels
    ? recipeOf(
        {
          choices: withLocked(choices, recipe.site, locked),
          levels,
          seed,
          radius: recipe.radius,
        },
        facts,
      )
    : { ...recipe, seed };
}

/**
 * The lists of the form. Each is asked with the choices stronger than its own
 * and the locked ones, so an entry without a reason can be chosen, though a
 * weaker choice may have to go.
 */
export function choiceOptions(
  choices: SiteChoices,
  radius: number,
  facts?: IClimateFacts,
  locked: readonly ChoiceKey[] = [],
): ISiteOptions {
  const optionsFor = (key: ChoiceKey): ISiteOptions =>
    siteOptions(
      only(
        choices,
        (other) =>
          other !== key &&
          (locked.includes(other) ||
            CHOICE_KEYS.indexOf(other) < CHOICE_KEYS.indexOf(key)),
      ),
      radius,
      facts,
    );
  return {
    climate: optionsFor('climate').climate,
    landform: optionsFor('landform').landform,
    water: optionsFor('water').water,
    settlement: optionsFor('settlement').settlement,
  };
}

/** What the player changes. A choice that is there without a value is Any. */
export interface ISiteChange {
  readonly choices?: Partial<Pick<SiteChoices, ChoiceKey>>;
  readonly levels?: Partial<ISiteLevels>;
  readonly radius?: BattlefieldRadius;
  /** Another planet or day; without facts, no planet. */
  readonly world?: { readonly facts?: IClimateFacts };
}

/** A choice that is drawn from now on. */
export interface IDroppedChoice {
  readonly key: ChoiceKey;
  readonly value: string;
  /** One sentence. */
  readonly reason: string;
}

export interface IChangedSite {
  readonly recipe: IBattlefieldRecipe;
  readonly dropped: readonly IDroppedChoice[];
  /** Why the change is not made; the recipe is then the one given. */
  readonly refused?: string;
}

/**
 * The keys to give up, in the order to try: the fewest first, and among as
 * many the weakest first.
 */
function waysToGiveUp(keys: readonly ChoiceKey[]): readonly ChoiceKey[][] {
  let ways: ChoiceKey[][] = [[]];
  for (const key of [...keys].reverse())
    ways = [...ways, ...ways.map((way) => [...way, key])];
  const strength = (way: readonly ChoiceKey[]) =>
    way.reduce((sum, key) => sum + 2 ** -CHOICE_KEYS.indexOf(key), 0);
  return ways.sort((a, b) => a.length - b.length || strength(a) - strength(b));
}

/**
 * The recipe after one change. Every other choice still allowed is kept; of the
 * rest as few as possible are given up, never the one just chosen and never a
 * locked one.
 */
export function changeSite(
  recipe: IBattlefieldRecipe,
  facts: IClimateFacts | undefined,
  change: ISiteChange,
  locked: readonly ChoiceKey[] = [],
): IChangedSite {
  const { site, seed } = recipe;
  const { choices, levels } = readSite(recipe, facts);
  const radius = change.radius ?? recipe.radius;
  const world = change.world ? change.world.facts : facts;
  // Only its size changes: a site that is kept stays.
  if (
    !levels &&
    !change.choices &&
    !change.levels &&
    !change.world &&
    !choicesRefusal({ landform: site.landform }, radius)
  )
    return { recipe: { ...recipe, radius }, dropped: [] };

  const before = levels
    ? choices
    : only(site, (key) => key !== 'settlement' || site.settlement !== 'none');
  const wanted = {
    ...withLocked(before, site, locked),
    ...change.choices,
  };
  const mayGo = CHOICE_KEYS.filter(
    (key) =>
      wanted[key] !== undefined &&
      !locked.includes(key) &&
      !(change.choices && key in change.choices),
  );
  for (const gone of waysToGiveUp(mayGo)) {
    const kept = only(wanted, (key) => !gone.includes(key));
    if (choicesRefusal(kept, radius, world)) continue;
    return {
      recipe: recipeOf(
        {
          choices: kept,
          levels: { ...USUAL, ...levels, ...change.levels },
          seed,
          radius,
        },
        world,
      ),
      dropped: gone.map((key) => ({
        key,
        value: wanted[key]!,
        // Fewer would have done if this one could stay.
        reason: choicesRefusal({ ...kept, [key]: wanted[key] }, radius, world)!,
      })),
    };
  }
  return {
    recipe,
    dropped: [],
    refused: choicesRefusal(
      only(wanted, (key) => !mayGo.includes(key)),
      radius,
      world,
    ),
  };
}
