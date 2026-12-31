/**
 * Which sites a planet can have: what the player may choose (`siteOptions`) and
 * the site of a number (`siteProfile`). A choice made by hand obeys the climate
 * table as a draw does (`climateRules.ts`), so an entry has a reason exactly
 * when choosing it throws.
 */
import type {
  IClimateFacts,
  ISiteOption,
  ISiteOptions,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { PlanetPublishable } from '@/types/starmap/StarSystem';

import {
  type ISiteProfile,
  type Landform,
  type Latitude,
  type Settlement,
  type SiteWater,
  type ValueSource,
  LANDFORMS,
  LATITUDES,
  SETTLEMENTS,
  SITE_CLIMATES,
  SITE_WATERS,
} from '@/types/battlefield/SiteProfile';

import { clamp, pick, streamOf } from './climateDraws';
import {
  type IPlace,
  type IWorld,
  fitting,
  isCoastal,
  kindOf,
  placeOf,
  placesOf,
  refusalOf,
  unmade,
  worldOf,
} from './climateRules';
import {
  type Weights,
  BANDS,
  CLIMATE_TABLE,
  NO_GROUND,
  RELIEF,
  SETTLEMENT_WEIGHTS,
  USUAL_CELSIUS,
} from './climateTable';

/**
 * What can be chosen for a map of this radius, on this world or on any
 * (without `facts`), given the other choices. An entry the generator cannot
 * make is left out; one the climate, the size or another choice rules out has
 * its reason.
 */
export function siteOptions(
  choices: SiteChoices,
  radius: number,
  facts?: IClimateFacts,
): ISiteOptions {
  // Without a world every climate brings its own temperature, so a chosen one is needed for a reason.
  const world = facts && worldOf(facts);
  const reasonOf = (asked: SiteChoices): string | undefined => {
    if (world) return refusalOf(world, asked, radius);
    const worlds = USUAL_CELSIUS.map((equator) => ({
      noAir: false,
      toxic: false,
      equator,
      share: 50,
      waterless: false,
    }));
    const reasons = (
      asked.climate
        ? [asked]
        : SITE_CLIMATES.map((climate) => ({ ...asked, climate }))
    ).flatMap((one) => worlds.map((any) => refusalOf(any, one, radius)));
    return reasons.includes(undefined) ? undefined : reasons[0];
  };
  const list = <K extends keyof SiteChoices>(
    key: K,
    values: readonly NonNullable<SiteChoices[K]>[],
  ): ISiteOption<NonNullable<SiteChoices[K]>>[] =>
    values
      .filter((value) => !unmade({ [key]: value }))
      .map((value) => {
        const reason = reasonOf({ ...choices, [key]: value });
        return reason ? { value, reason } : { value };
      });
  return {
    climate: list('climate', SITE_CLIMATES),
    landform: list('landform', LANDFORMS),
    water: list('water', SITE_WATERS),
    settlement: list('settlement', SETTLEMENTS),
  };
}

/** People and industry limit what the draw puts here; a choice may go beyond them. */
function likely(settlement: Settlement, facts: IClimateFacts): boolean {
  const people = facts.population ?? 0;
  const may: Readonly<Record<Settlement, boolean>> = {
    none: true,
    outpost: true,
    village: people > 0,
    farmland: people >= 1e5 && (facts.farming ?? 'C') !== 'F',
    town: people >= 1e5,
    city: people >= 1e7,
    industrial: people >= 1e5 && (facts.industry ?? 'F') !== 'F',
    spaceport: people >= 1e6,
  };
  return may[settlement];
}

/**
 * The place of a site number: its own draws where the choices allow them, else
 * another that they do. Throws a `RangeError` where none does.
 */
function placeFor(
  facts: IClimateFacts,
  site: number,
  world: IWorld,
  choices: SiteChoices,
  radius: number,
): IPlace {
  const drawn = (what: string) => streamOf(facts.id, site, what);
  const latitude =
    choices.latitude ??
    pick(
      Object.fromEntries(
        LATITUDES.map((band) => [band, BANDS[band].weight]),
      ) as Weights<Latitude>,
      drawn('latitude'),
    );
  const warmth = drawn('celsius').nextInt(11);
  const rain = drawn('moisture').nextInt(71);
  // MekHQ makes a tenth of the mountain ranges volcanic, fewer on mild worlds (OrogenyProfile.java:68).
  const volcanic =
    drawn('volcanic').nextInt(100) < (world.noAir || world.toxic ? 10 : 3);
  const own = placeOf(world, choices.climate, latitude, warmth, rain, volcanic);
  const known = new Map<string, boolean>();
  const fits = (place: IPlace): boolean => {
    const fit =
      known.get(kindOf(place)) ??
      fitting(place, choices, radius, world.waterless).sites.length > 0;
    known.set(kindOf(place), fit);
    return fit;
  };
  const possible = !unmade(choices);
  if (possible && fits(own)) return own;
  const places = possible ? placesOf(world, choices).filter(fits) : [];
  // No place has all of the choices: say which rule is in the way.
  if (places.length === 0)
    throw new RangeError(refusalOf(world, choices, radius));
  const random = drawn('fitting');
  const found =
    places[
      Number(
        pick(
          Object.fromEntries(
            places.map((place, at) => [at, BANDS[place.latitude].weight]),
          ),
          random,
        ),
      )
    ]!;
  // Another moisture of the same climate, so that such sites are not all alike.
  const moist = Array.from({ length: 71 }, (_, at) =>
    placeOf(
      world,
      choices.climate,
      found.latitude,
      found.warmth,
      at,
      found.climate === 'volcanic',
    ),
  ).filter((place) => place.climate === found.climate);
  return moist[random.nextInt(moist.length)]!;
}

/** The weaker of the labels of recorded facts: a draw where one is missing. */
function sourceOf(
  facts: IClimateFacts,
  ...of: readonly PlanetPublishable[]
): ValueSource {
  if (
    of.some(
      (fact) =>
        (fact === 'celsius' || fact === 'water') && facts[fact] === undefined,
    )
  )
    return 'drawn';
  return of.some((fact) => facts.unpublished?.includes(fact))
    ? 'planet_unpublished'
    : 'planet';
}

/**
 * Site number `site` of a world, on a map of `radius`. The same world, number,
 * choices and radius always give the same site. Every entry `siteOptions`
 * offers can be chosen; one it gives a reason for throws a `RangeError` with
 * that sentence.
 */
export function siteProfile(
  facts: IClimateFacts,
  site: number,
  choices: SiteChoices,
  radius: number,
): ISiteProfile {
  const world = worldOf(facts);
  const drawn = (what: string) => streamOf(facts.id, site, what);
  const place = placeFor(facts, site, world, choices, radius);
  const { climate, airless, celsius, moisture, latitude } = place;
  const row = CLIMATE_TABLE[climate];
  const { sites } = fitting(place, choices, radius, world.waterless);

  const forms = Array.from(new Set(sites.map(([form]) => form)));
  const formWeight = (form: Landform): number => {
    if (!isCoastal(form)) return row.landforms[form]!;
    if (choices.water) return 1;
    return form === 'coast'
      ? Math.max(0, world.share - 20)
      : Math.max(0, (world.share - 70) * 2);
  };
  const weighted = forms.map((form) => [form, formWeight(form)] as const);
  const landform =
    choices.landform ??
    pick(
      Object.fromEntries(
        weighted.every(([, weight]) => weight === 0)
          ? forms.map((form) => [form, 1])
          : weighted,
      ) as Weights<Landform>,
      drawn('landform'),
    );
  const onForm = sites.filter(([form]) => form === landform);
  const water =
    choices.water ??
    pick(
      Object.fromEntries(
        onForm.map(([, name]) => {
          const wet = name !== 'none' && name !== 'dry_bed';
          const channel =
            /river|dry_bed/.test(name) &&
            (landform === 'valley' || landform === 'canyon')
              ? 3
              : 1;
          return [
            name,
            row.waters[name]! *
              channel *
              (wet ? 20 + moisture : 120 - moisture),
          ];
        }),
      ) as Weights<SiteWater>,
      drawn('water'),
    );
  const onWater = onForm.filter(([, name]) => name === water);
  const settlement =
    choices.settlement ??
    pick(
      Object.fromEntries(
        onWater
          .filter(([, , kind]) => likely(kind, facts))
          .map(([, , kind]) => [
            kind,
            SETTLEMENT_WEIGHTS[kind] *
              (kind === 'city' && (facts.population ?? 0) >= 1e9 ? 2 : 1),
          ]),
      ) as Weights<Settlement>,
      drawn('settlement'),
    );

  const barren = airless || facts.life === 'none' || row.plants === 'none';
  const scant =
    (facts.taint?.startsWith('tainted') ? 2 : 1) *
    (facts.life === 'microbes' ? 4 : 1);
  const vegetation = barren
    ? 0
    : Math.floor(
        (row.vegetation *
          (50 + Math.floor(moisture / 2)) *
          (60 + drawn('vegetation').nextInt(41))) /
          10_000 /
          scant,
      ) / 100;
  const relief =
    clamp(RELIEF[landform] + drawn('relief').nextInt(21) - 10, [0, 100]) / 100;

  // Where the air comes from: nobody's record, the rock beside a giant or belt, or the planet's entry.
  const air = (fact: 'pressure' | 'taint'): ValueSource =>
    facts.airUnrecorded ||
    (NO_GROUND.includes(facts.kind) && facts.pressure !== 'vacuum')
      ? 'assumed'
      : sourceOf(facts, fact);
  const chosen = (value: unknown, else_: ValueSource): ValueSource =>
    value === undefined ? else_ : 'choice';
  const climateSource: ValueSource =
    climate === 'volcanic'
      ? 'drawn'
      : climate === 'airless'
        ? air('pressure')
        : climate === 'toxic'
          ? air('taint')
          : sourceOf(facts, 'celsius', 'water');
  const sources: ISiteProfile['sources'] = {
    climate: chosen(choices.climate, climateSource),
    latitude: chosen(choices.latitude, 'drawn'),
    // A value a chosen climate moved into its range is the table's.
    celsius:
      celsius === place.natural.celsius
        ? sourceOf(facts, 'celsius')
        : 'assumed',
    moisture:
      moisture !== place.natural.moisture
        ? 'assumed'
        : world.noAir
          ? air('pressure')
          : sourceOf(facts, 'water'),
    airless: chosen(choices.climate, air('pressure')),
    landform: chosen(choices.landform, 'drawn'),
    water: chosen(choices.water, 'drawn'),
    settlement: chosen(choices.settlement, 'drawn'),
    relief: 'drawn',
    vegetation: barren ? 'assumed' : 'drawn',
    plants: 'assumed',
    groundCover: 'assumed',
    style: 'assumed',
  };

  return {
    version: 1,
    climate,
    latitude,
    celsius,
    landform,
    water,
    relief,
    moisture: moisture / 100,
    plants: vegetation ? row.plants : 'none',
    vegetation,
    groundCover: row.ground,
    settlement,
    style:
      airless || climate === 'toxic'
        ? 'sealed'
        : climate === 'cold' || climate === 'frozen'
          ? 'frozen'
          : climate === 'dry' || climate === 'desert' || climate === 'scorched'
            ? 'dry'
            : 'open',
    airless,
    sources,
  };
}

/** How much of woods or of hills a player asks for. Not part of the climate. */
export const SITE_LEVELS = ['less', 'usual', 'more'] as const;
export type SiteLevel = (typeof SITE_LEVELS)[number];

const WOODS: Record<SiteLevel, number> = { less: 0.5, usual: 1, more: 1.6 };
const RELIEF_CHANGE: Record<SiteLevel, number> = {
  less: -0.2,
  usual: 0,
  more: 0.2,
};

const share = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * A finished site with fewer or more woods and hills: woods halve or multiply
 * the vegetation by 1.6, hills take 0.2 from the relief or add it, both kept
 * between 0 and 1.
 */
export function withLevels(
  site: ISiteProfile,
  { woods, hills }: { readonly woods: SiteLevel; readonly hills: SiteLevel },
): ISiteProfile {
  return {
    ...site,
    vegetation: share(site.vegetation * WOODS[woods]),
    relief: share(site.relief + RELIEF_CHANGE[hills]),
  };
}
