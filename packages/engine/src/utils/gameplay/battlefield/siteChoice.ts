/**
 * The choices behind a map's site, and what becomes of them when one changes.
 * The site says in `sources` what was chosen. Its woods and hills stand beside
 * the recipe (`IMapChoice.levels`); where they do not, as in a code, they are
 * found by making the site anew. The map number is the number of the site too,
 * so another number is another place. Works go along with every change; where
 * the map can have none they stand beside the recipe.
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
  IBattlefieldRecipe,
  IBattlefieldSize,
  IWorksRequest,
} from '@/types/battlefield/Battlefield';
import type { IMapChoice, ISiteLevels } from '@/types/battlefield/MapChoice';
import type {
  IClimateFacts,
  ISiteOptions,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { type SizeLike, sizeOf, storedSize } from '@/utils/gameplay/boardShape';

import { choicesRefusal, siteOptions, siteProfile } from './climate';
import { GENERATOR_VERSION } from './generate';
import { SITE_LEVELS, type SiteLevel, withLevels } from './levels';
import { worksRefusal } from './pairs';
import { recipeText, withSize } from './recipe';

/** The choices offered, the strongest first. */
export const CHOICE_KEYS = [
  'climate',
  'landform',
  'water',
  'settlement',
] as const;
export type ChoiceKey = (typeof CHOICE_KEYS)[number];

/** A map without its planet. */
type SiteMap = Omit<IMapChoice, 'place'>;

/** What a single landform has, beside the woods and hills of every one. */
const OWN_LEVELS = [
  'mountainOn',
  'canyonRuns',
  'canyonFloor',
  'high',
  'climbHeight',
  'climbRoad',
] as const;
/** Those of them that a site or some levels name. */
const ownLevels = (
  of: Pick<ISiteLevels, (typeof OWN_LEVELS)[number]>,
): Partial<ISiteLevels> =>
  Object.fromEntries(
    OWN_LEVELS.filter((key) => of[key]).map((key) => [key, of[key]]),
  );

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

/**
 * What the player fixed about the site of a map, on the world of `facts`. The
 * number of a long map once drew its landform, and its climate for it, from
 * fewer landforms, and may now draw others. Such a landform reads as chosen, and
 * the climate too where that is not enough, so that the map keeps its levels.
 */
export function readSite(map: SiteMap, facts?: IClimateFacts): IReadSite {
  const read = readMade(map, facts);
  const { recipe } = map;
  const { site, seed } = recipe;
  if (
    read.levels ||
    recipe.halfWidth === undefined ||
    site.sources.landform !== 'drawn'
  )
    return read;
  const asked = (changes: Partial<ISiteProfile>) =>
    readMade(
      { ...map, recipe: { ...recipe, site: { ...site, ...changes } } },
      facts,
    );
  const chosen = asked({ sources: { ...site.sources, landform: 'choice' } });
  if (chosen.levels) return chosen;
  const choices = {
    ...read.choices,
    climate: site.climate,
    landform: site.landform,
  };
  if (choicesRefusal(choices, recipe, facts)) return read;
  // A chosen climate has another temperature than a drawn one.
  const { celsius, sources } = siteProfile(facts, seed, choices, recipe);
  const both = asked({ celsius, sources });
  return both.levels ? both : read;
}

/** The choices of a site and, if these rules make it of them, its levels. */
function readMade(
  { recipe, levels: kept }: SiteMap,
  facts?: IClimateFacts,
): IReadSite {
  const { site, seed } = recipe;
  const choices = only(site, (key) => site.sources[key] === 'choice');
  // A code may ask for what no choice gives.
  if (choicesRefusal(choices, recipe, facts)) return { choices };
  const usual = siteProfile(facts, seed, choices, recipe);
  const made = (levels: ISiteLevels) =>
    withLevels(usual, levels, sizeOf(recipe));
  const own = recipeText(recipe);
  const fits = (levels: ISiteLevels) =>
    recipeText({ ...recipe, site: made(levels) }) === own;
  if (kept && fits(kept)) return { choices, levels: kept };
  const levels = {
    woods: LEVELS_TRIED.find(
      (woods) => made({ ...USUAL, woods }).vegetation === site.vegetation,
    ),
    hills: LEVELS_TRIED.find(
      (hills) => made({ ...USUAL, hills }).relief === site.relief,
    ),
  };
  const { woods, hills } = levels;
  if (!woods || !hills) return { choices };
  const found = {
    woods,
    hills,
    ...ownLevels(site),
  };
  return fits(found) ? { choices, levels: found } : { choices };
}

/** All that decides a map but its planet. */
interface IAsked {
  readonly choices: SiteChoices;
  readonly levels: ISiteLevels;
  readonly seed: number;
  readonly size: IBattlefieldSize;
  readonly works?: IWorksRequest;
}

/** Usual levels are not told: they are what a site without others reads as. */
const mapOf = (
  { choices, levels, seed, size, works }: IAsked,
  facts?: IClimateFacts,
): SiteMap =>
  withWorks(
    {
      recipe: {
        site: withLevels(
          siteProfile(facts, seed, choices, size),
          levels,
          sizeOf(size),
        ),
        seed,
        ...storedSize(size),
        generatorVersion: GENERATOR_VERSION,
      },
      ...((levels.woods !== 'usual' ||
        levels.hills !== 'usual' ||
        Object.keys(ownLevels(levels)).length > 0) && { levels }),
    },
    works,
  );

/** A small map of these choices without a planet. */
export const firstRecipe = (
  choices: SiteChoices,
  seed = 1,
): IBattlefieldRecipe =>
  mapOf({ choices, levels: USUAL, seed, size: { radius: 8 } }).recipe;

/** The choice alone, without what a page adds to it, as it is stored. */
export const choiceOf = ({
  recipe,
  place,
  levels,
  works,
}: IMapChoice): IMapChoice => ({
  recipe,
  ...(place && { place }),
  ...(levels && { levels }),
  ...(works && { works }),
});

/** The works asked for, whether or not the map can have them. */
const worksOf = ({ recipe, works }: SiteMap): IWorksRequest | undefined =>
  recipe.works ?? works;

/** The same map with these works, or with none. */
export function withWorks(map: IMapChoice, works?: IWorksRequest): IMapChoice {
  const { works: _old, ...bare } = map.recipe;
  return choiceOf(
    works && !worksRefusal(bare.site, sizeOf(bare))
      ? { ...map, recipe: { ...bare, works }, works: undefined }
      : { ...map, recipe: bare, works },
  );
}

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
export function numberedMap(
  map: IMapChoice,
  seed: number,
  facts?: IClimateFacts,
  locked: readonly ChoiceKey[] = [],
): IMapChoice {
  const { recipe, place } = map;
  if (seed === recipe.seed) return choiceOf(map);
  const { choices, levels } = readSite(map, facts);
  if (!levels) return choiceOf({ ...map, recipe: { ...recipe, seed } });
  const made = mapOf(
    {
      choices: withLocked(choices, recipe.site, locked),
      levels,
      seed,
      size: recipe,
      works: worksOf(map),
    },
    facts,
  );
  return choiceOf({ ...made, place });
}

/**
 * The lists of the form. Each is asked with the choices stronger than its own
 * and the locked ones, so an entry without a reason can be chosen, though a
 * weaker choice may have to go.
 */
export function choiceOptions(
  choices: SiteChoices,
  size: SizeLike,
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
      size,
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
  readonly size?: IBattlefieldSize;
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

export interface IChangedSite extends SiteMap {
  readonly dropped: readonly IDroppedChoice[];
  /** Why the change is not made; the map is then the one given. */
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
 * The map after one change. Every other choice still allowed is kept; of the
 * rest as few as possible are given up, never the one just chosen and never a
 * locked one.
 */
export function changeSite(
  map: SiteMap,
  facts: IClimateFacts | undefined,
  change: ISiteChange,
  locked: readonly ChoiceKey[] = [],
): IChangedSite {
  const { recipe } = map;
  const { site, seed } = recipe;
  const { choices, levels } = readSite(map, facts);
  const size = change.size ?? recipe;
  const world = change.world ? change.world.facts : facts;
  // Only its size changes: a site that is kept stays.
  if (
    !levels &&
    !change.choices &&
    !change.levels &&
    !change.world &&
    !choicesRefusal(
      { landform: site.landform, settlement: site.settlement },
      size,
    )
  )
    return {
      ...withWorks({ recipe: withSize(recipe, size) }, worksOf(map)),
      dropped: [],
    };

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
    if (choicesRefusal(kept, size, world)) continue;
    return {
      ...mapOf(
        {
          choices: kept,
          levels: {
            ...USUAL,
            ...ownLevels(site),
            ...levels,
            ...change.levels,
          },
          seed,
          size,
          works: worksOf(map),
        },
        world,
      ),
      dropped: gone.map((key) => ({
        key,
        value: wanted[key]!,
        // Fewer would have done if this one could stay.
        reason: choicesRefusal({ ...kept, [key]: wanted[key] }, size, world)!,
      })),
    };
  }
  return {
    ...choiceOf({ ...map, place: undefined }),
    dropped: [],
    refused: choicesRefusal(
      only(wanted, (key) => !mayGo.includes(key)),
      size,
      world,
    ),
  };
}
