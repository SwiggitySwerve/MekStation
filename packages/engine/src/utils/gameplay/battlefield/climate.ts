/**
 * Which sites a planet can have: what the player may choose (`siteOptions`) and
 * the site of a number (`siteProfile`). A choice made by hand obeys the climate
 * table as a draw does, and a planet limits its climates (`climateRules.ts`),
 * so an entry has a reason exactly when choosing it throws.
 */
import type {
  IClimateFacts,
  ISiteOption,
  ISiteOptions,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { PlanetPublishable } from '@/types/starmap/StarSystem';

import {
  type IGroundCover,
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
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  type IBoardSize,
  type SizeLike,
  sizeFrom,
} from '@/utils/gameplay/boardShape';

import {
  type Asked,
  type IPlace,
  clamp,
  fitting,
  isCoastal,
  kindsOfPlaces,
  openPlace,
  openPlaces,
  pick,
  placeOf,
  placesOf,
  refusalOf,
  streamOf,
  unmade,
  worldsOf,
} from './climateRules';
import {
  type Weights,
  BANDS,
  CHOSEN,
  CLIMATE_TABLE,
  NO_GROUND,
  RELIEF,
  SETTLEMENT_WEIGHTS,
} from './climateTable';

/** Without a planet the latitude changes nothing, so it is not asked. */
const asChosen = (choices: SiteChoices, facts?: IClimateFacts): SiteChoices =>
  facts ? choices : { ...choices, latitude: undefined };

/** Why no site has all of these choices; nothing when `siteProfile` makes one. */
export const choicesRefusal = (
  choices: SiteChoices,
  size: SizeLike,
  facts?: IClimateFacts,
): string | undefined =>
  refusalOf(
    kindsOfPlaces(choices, facts),
    asChosen(choices, facts),
    sizeFrom(size),
    new Map(),
  );

/**
 * What can be chosen for a map of this size, on this world or on any
 * (without `facts`), given the other choices. An entry the generator cannot
 * make is left out; one the world, the climate, the size or another choice
 * rules out has its reason.
 */
export function siteOptions(
  choices: SiteChoices,
  size: SizeLike,
  facts?: IClimateFacts,
): ISiteOptions {
  const places = kindsOfPlaces(choices, facts);
  const asked: Asked = new Map();
  const board = sizeFrom(size);
  const list = <K extends keyof SiteChoices>(
    key: K,
    values: readonly NonNullable<SiteChoices[K]>[],
  ): ISiteOption<NonNullable<SiteChoices[K]>>[] =>
    values
      .filter((value) => !unmade({ [key]: value }))
      .map((value) => {
        const reason = refusalOf(
          places,
          asChosen({ ...choices, [key]: value }, facts),
          board,
          asked,
        );
        return reason ? { value, reason } : { value };
      });
  return {
    climate: list('climate', SITE_CLIMATES),
    landform: list('landform', LANDFORMS),
    water: list('water', SITE_WATERS),
    settlement: list('settlement', SETTLEMENTS),
  };
}

/**
 * People and industry limit what the draw puts on a planet; a choice may go
 * beyond them, and without a planet nothing limits it.
 */
function likely(settlement: Settlement, facts?: IClimateFacts): boolean {
  if (!facts) return true;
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

/** A stream of one value of one site. */
type Draw = (what: string) => ReturnType<typeof streamOf>;

/**
 * The place of a site number on a world: its own draws where the choices allow
 * them, else another natural place of the world that they do. Only where the
 * world's drawn values allow none are other values of its unrecorded facts
 * tried. Throws a `RangeError` where none does.
 */
function planetPlace(
  facts: IClimateFacts,
  drawn: Draw,
  choices: SiteChoices,
  size: IBoardSize,
  asked: Asked,
): IPlace {
  const [world, ...others] = worldsOf(facts);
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
  const own = placeOf(world, latitude, warmth, rain, volcanic);
  const wanted = (place: IPlace): boolean =>
    (!choices.climate || place.climate === choices.climate) &&
    (!choices.latitude || place.latitude === choices.latitude) &&
    fitting(place, choices, size, asked).sites.length > 0;
  const possible = !unmade(choices);
  if (possible && wanted(own)) return own;
  let places = possible ? placesOf(world).filter(wanted) : [];
  if (possible && places.length === 0)
    places = others.flatMap(placesOf).filter(wanted);
  // No place has all of the choices: say which rule is in the way.
  if (places.length === 0)
    throw new RangeError(
      refusalOf([world, ...others].flatMap(placesOf), choices, size, asked),
    );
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
      found.world!,
      found.latitude,
      found.warmth,
      at,
      found.climate === 'volcanic',
    ),
  ).filter((place) => place.climate === found.climate && wanted(place));
  return moist[random.nextInt(moist.length)]!;
}

/**
 * The place of a site number without a planet: the chosen climate, or one drawn
 * evenly, at a temperature and moisture drawn inside its range; where the
 * choices do not fit that, another temperature or climate where they do.
 */
function openSite(
  drawn: Draw,
  choices: SiteChoices,
  size: IBoardSize,
  asked: Asked,
): IPlace {
  const latitude =
    choices.latitude ?? LATITUDES[drawn('latitude').nextInt(LATITUDES.length)]!;
  const between = (
    [low, high]: readonly [number, number],
    what: string,
  ): number => low + drawn(what).nextInt(high - low + 1);
  const climate =
    choices.climate ??
    SITE_CLIMATES[drawn('climate').nextInt(SITE_CLIMATES.length)]!;
  const own = openPlace(
    climate,
    latitude,
    between(CHOSEN[climate].celsius, 'celsius'),
    between(CHOSEN[climate].moisture, 'moisture'),
  );
  const wanted = (place: IPlace): boolean =>
    fitting(place, choices, size, asked).sites.length > 0;
  const possible = !unmade(choices);
  if (possible && wanted(own)) return own;
  const places = possible
    ? openPlaces(latitude, choices.climate).filter(wanted)
    : [];
  if (places.length === 0)
    throw new RangeError(refusalOf(openPlaces(latitude), choices, size, asked));
  const random = drawn('fitting');
  const climates = Array.from(new Set(places.map((place) => place.climate)));
  const other = climates[random.nextInt(climates.length)]!;
  const of = places.filter((place) => place.climate === other);
  return openPlace(
    other,
    latitude,
    of[random.nextInt(of.length)]!.celsius,
    between(CHOSEN[other].moisture, 'moisture'),
  );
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

/** Labels from the weakest to the strongest. */
const STRENGTH: readonly ValueSource[] = [
  'drawn',
  'assumed',
  'planet_unpublished',
  'planet',
];
/** The label of a value made from several facts. */
const weakest = (...labels: readonly ValueSource[]): ValueSource =>
  STRENGTH.find((label) => labels.includes(label))!;

/** What snow and ice cover, without water: bare ground, a quarter of it rough. */
function waterlessCover(
  cover: readonly IGroundCover[],
): readonly IGroundCover[] {
  const icy = ({ terrain }: IGroundCover) =>
    terrain === TerrainType.Snow || terrain === TerrainType.Ice;
  const lost = cover.filter(icy).reduce((sum, { share }) => sum + share, 0);
  if (lost === 0) return cover;
  const rough = cover.find(({ terrain }) => terrain === TerrainType.Rough);
  return [
    ...cover.filter((one) => !icy(one) && one !== rough),
    {
      terrain: TerrainType.Rough,
      share: Math.round(((rough?.share ?? 0) + lost / 4) * 100) / 100,
    },
  ];
}

/** The least share of the land of a coast or of islands that is beach. */
const BEACH: Partial<Record<Landform, number>> = { coast: 0.16, islands: 0.25 };

/**
 * The ground of a climate, on a coast and on islands with a beach before all
 * else: `cover` lays sand there only within 2 hexes of the sea.
 */
function withBeach(
  ground: ISiteProfile['groundCover'],
  landform: Landform,
): ISiteProfile['groundCover'] {
  const least = BEACH[landform];
  if (least === undefined) return ground;
  const isSand = ({ terrain }: { readonly terrain: TerrainType }) =>
    terrain === TerrainType.Sand;
  const share = Math.max(least, ground.find(isSand)?.share ?? 0);
  return [
    { terrain: TerrainType.Sand, share },
    ...ground.filter((cover) => !isSand(cover)),
  ];
}

/**
 * Site number `site` of a world, or without `facts` of no world, on a map of
 * `size`. The same world, number, choices and size always give the same
 * site. Every entry `siteOptions` offers can be chosen; one it gives a reason
 * for throws a `RangeError` with that sentence.
 */
export function siteProfile(
  facts: IClimateFacts | undefined,
  site: number,
  choices: SiteChoices,
  size: SizeLike,
): ISiteProfile {
  const drawn: Draw = (what) => streamOf(facts?.id ?? 'no planet', site, what);
  const asked: Asked = new Map();
  const board = sizeFrom(size);
  const place = facts
    ? planetPlace(facts, drawn, choices, board, asked)
    : openSite(drawn, choices, board, asked);
  const { climate, airless, celsius, moisture, latitude, world } = place;
  const row = CLIMATE_TABLE[climate];
  const { sites } = fitting(place, choices, board, asked);
  // Half the surface is under water where there is no planet.
  const share = world?.share ?? 50;
  const forms = Array.from(new Set(sites.map(([form]) => form)));
  const formWeight = (form: Landform): number => {
    if (!isCoastal(form)) return row.landforms[form]!;
    if (choices.water) return 1;
    return form === 'coast'
      ? Math.max(0, share - 20)
      : Math.max(0, (share - 70) * 2);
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
              (kind === 'city' && (facts?.population ?? 0) >= 1e9 ? 2 : 1),
          ]),
      ) as Weights<Settlement>,
      drawn('settlement'),
    );

  // Nothing grows without air or life, or above 50 °C.
  const barren =
    airless || facts?.life === 'none' || row.plants === 'none' || celsius > 50;
  const scant =
    (facts?.taint?.startsWith('tainted') ? 2 : 1) *
    (facts?.life === 'microbes' ? 4 : 1);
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

  const recorded = (...of: readonly PlanetPublishable[]): ValueSource =>
    facts ? sourceOf(facts, ...of) : 'drawn';
  // Where the air comes from: nobody's record, the rock beside a giant or belt, or the planet's entry.
  const air = (fact: 'pressure' | 'taint'): ValueSource =>
    facts?.airUnrecorded ||
    (NO_GROUND.includes(facts?.kind) && facts?.pressure !== 'vacuum')
      ? 'assumed'
      : recorded(fact);
  const chosen = (value: unknown, else_: ValueSource): ValueSource =>
    value === undefined ? else_ : 'choice';
  // The air says whether a world is airless or toxic at all, so it counts towards every climate.
  const climateSource: ValueSource =
    !facts || climate === 'volcanic'
      ? 'drawn'
      : climate === 'airless'
        ? air('pressure')
        : weakest(
            air('pressure'),
            air('taint'),
            climate === 'toxic' ? 'planet' : recorded('celsius', 'water'),
          );
  const sources: ISiteProfile['sources'] = {
    climate: chosen(choices.climate, climateSource),
    latitude: chosen(choices.latitude, 'drawn'),
    celsius: recorded('celsius'),
    moisture: world?.noAir ? air('pressure') : recorded('water'),
    airless: chosen(choices.climate, air('pressure')),
    landform: chosen(choices.landform, 'drawn'),
    water: chosen(choices.water, 'drawn'),
    settlement: chosen(choices.settlement, 'drawn'),
    relief: 'drawn',
    vegetation: !barren
      ? 'drawn'
      : facts?.life === 'none'
        ? recorded('life')
        : 'assumed',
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
    groundCover:
      facts?.water === 0
        ? waterlessCover(row.ground)
        : withBeach(row.ground, landform),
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
