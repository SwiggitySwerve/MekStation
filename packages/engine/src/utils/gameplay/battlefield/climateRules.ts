/**
 * What the climate, the size of the map and nature allow: the places a site can
 * be at and the rules it must keep. `refusalOf` is the one answer both
 * `siteOptions` and `siteProfile` give.
 */
import type {
  IClimateFacts,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  type Landform,
  type Latitude,
  type Settlement,
  type SiteClimate,
  type SiteWater,
  LANDFORMS,
  LATITUDES,
  SETTLEMENTS,
  SITE_CLIMATES,
  SITE_WATERS,
} from '@/types/battlefield/SiteProfile';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import {
  type Weights,
  BANDS,
  CHOSEN,
  CLIMATE_TABLE,
  DRAWN,
  NO_GROUND,
  USUAL_CELSIUS,
  USUAL_WATER,
} from './climateTable';
import { BY_NAME_ONLY, canMake, sizeRefusal } from './pairs';
import {
  LANDFORM_WORDS,
  SETTLEMENT_WORDS,
  WATER_WORDS,
  some,
} from './siteWords';

/** A stream of its own for each value, so a value added later moves no other. */
export const streamOf = (...key: readonly (string | number)[]): SeededRandom =>
  new SeededRandom(identitySeed(key.join('|')));

/** The key of one weight, drawn by the weights. Some weight must be above 0. */
export function pick<K extends string>(
  weights: Weights<K>,
  random: SeededRandom,
): K {
  const entries = (Object.entries(weights) as [K, number][]).filter(
    ([, w]) => w > 0,
  );
  let left = random.nextInt(entries.reduce((sum, [, w]) => sum + w, 0));
  for (const [key, weight] of entries) if ((left -= weight) < 0) return key;
  throw new Error('Nothing to draw from');
}

export const clamp = (
  value: number,
  [min, max]: readonly [number, number],
): number => Math.min(max, Math.max(min, value));

/** A value between the ends of the quartiles, a quarter of them in each. */
function usual(quartiles: readonly number[], random: SeededRandom): number {
  const at = random.nextInt(4);
  return (
    quartiles[at]! + random.nextInt(quartiles[at + 1]! - quartiles[at]! + 1)
  );
}

/** What holds for every site of a world. */
export interface IWorld {
  readonly noAir: boolean;
  readonly toxic: boolean;
  /** At the equator. */
  readonly equator: number;
  /** Percent of the surface under water. */
  readonly share: number;
  readonly waterless: boolean;
}

/**
 * The worlds these facts may describe. The first fills each unrecorded
 * temperature and water share with a value drawn once for the world, and takes
 * unrecorded air as ordinary; the others, present only where a fact is
 * unrecorded, try other values of it.
 */
export function worldsOf(facts: IClimateFacts): [IWorld, ...IWorld[]] {
  const drawn = (what: string) => streamOf(facts.id, 'planet', what);
  const first: IWorld = {
    noAir:
      NO_GROUND.includes(facts.kind) ||
      facts.pressure === 'vacuum' ||
      facts.pressure === 'trace',
    toxic: facts.taint?.startsWith('toxic') ?? false,
    equator: facts.celsius ?? usual(USUAL_CELSIUS, drawn('celsius')),
    share: facts.water ?? usual(USUAL_WATER, drawn('water')),
    waterless: facts.water === 0,
  };
  const air = facts.airUnrecorded
    ? [first, { noAir: true }, { toxic: true }]
    : [first];
  const equators = facts.celsius === undefined ? USUAL_CELSIUS : [];
  // The lowest, the middle and the highest share.
  const shares = facts.water === undefined ? [13, 57, 96] : [];
  const others = air.flatMap((gas) =>
    [first.equator, ...equators].flatMap((equator) =>
      [first.share, ...shares].map((share) => ({
        ...first,
        ...gas,
        equator,
        share,
      })),
    ),
  );
  return [first, ...others.slice(1)];
}

/** A place: what decides which landforms, waters and settlements it can have. */
export interface IPlace {
  readonly latitude: Latitude;
  /** 0 to 10, the draw of the temperature on a planet; else 0. */
  readonly warmth: number;
  readonly climate: SiteClimate;
  readonly celsius: number;
  readonly moisture: number;
  readonly airless: boolean;
  /** The world it is on; none where there is no planet. */
  readonly world?: IWorld;
}

/**
 * The place of these draws on a world, its climate the one nature gives there.
 * `rain` is 0 to 70, the draw of the moisture.
 */
export function placeOf(
  world: IWorld,
  latitude: Latitude,
  warmth: number,
  rain: number,
  volcanic: boolean,
): IPlace {
  const celsius = Math.max(
    -273,
    world.equator + (world.noAir ? 0 : BANDS[latitude].celsius) + warmth - 5,
  );
  const moisture =
    world.noAir || celsius >= 100
      ? 0
      : clamp(20 + Math.floor((world.share * 55) / 100) + rain - 35, [0, 100]);
  const climate = volcanic
    ? 'volcanic'
    : world.noAir
      ? 'airless'
      : world.toxic
        ? 'toxic'
        : DRAWN.find((name) => {
            const when = CLIMATE_TABLE[name].when!;
            return (
              clamp(celsius, when.celsius) === celsius &&
              clamp(moisture, when.moisture) === moisture
            );
          })!;
  return {
    latitude,
    warmth,
    climate,
    celsius,
    moisture,
    airless: climate === 'airless' || (volcanic && world.noAir),
    world,
  };
}

/** Every kind of place the draws of a world can give. */
export function placesOf(world: IWorld): IPlace[] {
  // Moisture decides a climate only by these bounds.
  const base = 20 + Math.floor((world.share * 55) / 100);
  const rains = [
    0,
    70,
    ...[20, 35, 50, 70].map((bound) => bound - base + 35),
  ].filter((rain) => rain >= 0 && rain <= 70);
  const places = new Map<string, IPlace>();
  for (const latitude of LATITUDES)
    for (let warmth = 0; warmth <= 10; warmth++)
      for (const volcanic of [false, true])
        for (const rain of rains) {
          const place = placeOf(world, latitude, warmth, rain, volcanic);
          places.set(`${latitude} ${warmth} ${place.climate}`, place);
        }
  return Array.from(places.values());
}

/** A place where there is no planet, of a climate and at its temperature. */
export const openPlace = (
  climate: SiteClimate,
  latitude: Latitude,
  celsius: number,
  moisture: number,
): IPlace => ({
  latitude,
  warmth: 0,
  climate,
  celsius,
  moisture: celsius >= 100 ? 0 : moisture,
  airless: climate === 'airless',
});

/** Every temperature of every climate, or of one, where there is no planet. */
export const openPlaces = (
  latitude: Latitude,
  chosen?: SiteClimate,
): IPlace[] =>
  (chosen ? [chosen] : SITE_CLIMATES).flatMap((climate) => {
    const [low, high] = CHOSEN[climate].celsius;
    return Array.from({ length: high - low + 1 }, (_, i) =>
      openPlace(climate, latitude, low + i, CHOSEN[climate].moisture[0]),
    );
  });

export const isCoastal = (landform: Landform): boolean =>
  landform === 'coast' || landform === 'islands';
const isSea = (water: SiteWater): boolean =>
  water === 'sea' || water === 'frozen_sea';

const capital = (words: string): string =>
  words[0]!.toUpperCase() + words.slice(1);

/** A rule broken: `rank` is higher for a rule that is asked later. */
interface IBroken {
  readonly rank: number;
  /** Written only when asked for: most rules broken are never read. */
  readonly reason: (climate?: SiteClimate) => string;
  /** The value no climate row here has, so that another choice may be at fault. */
  readonly lacks?: SiteChoices;
}

/** The first rule that keeps water from a place. */
function waterRefusal(water: SiteWater, place: IPlace): IBroken | undefined {
  if (water === 'none') return undefined;
  if (water === 'dry_bed')
    return place.airless
      ? { rank: 3, reason: () => 'There is no dry bed without air.' }
      : undefined;
  if (place.airless)
    return { rank: 3, reason: () => 'There is no water without air.' };
  if (place.celsius >= 100)
    return {
      rank: 4,
      reason: () => 'No water stays liquid at 100 °C or more.',
    };
  if (place.world?.waterless)
    return { rank: 5, reason: () => 'This world has no water.' };
  const freezes = isSea(water) ? -5 : 0;
  const frozen = water.startsWith('frozen_');
  if (frozen === place.celsius < freezes) return undefined;
  return {
    rank: 6,
    reason: () => {
      const who = isSea(water)
        ? 'The sea freezes'
        : water.endsWith('lake')
          ? 'Lakes freeze'
          : 'Rivers freeze';
      return `${who} ${frozen ? 'only ' : ''}below ${freezes} °C.`;
    },
  };
}

const OF_THIS_WORLD = 'No site of this world';
/** A value the climate's row does not have. */
const absent = (rank: number, lacks: SiteChoices, word: string): IBroken => ({
  rank,
  lacks,
  reason: (climate) =>
    climate
      ? `${capital(some(climate))} site has no ${word}.`
      : `${OF_THIS_WORLD} has ${some(word)}.`,
});

/** The first rule these values break at a place; nothing for a site that is allowed. */
function broken(
  place: IPlace,
  landform: Landform,
  water: SiteWater,
  settlement: Settlement,
  size: IBoardSize,
): IBroken | undefined {
  const tooSmall = sizeRefusal(size, { landform, settlement });
  if (tooSmall) return { rank: 1, reason: () => tooSmall };
  if (isCoastal(landform) !== isSea(water))
    return {
      rank: 2,
      reason: () =>
        isSea(water)
          ? 'The sea comes with the coast.'
          : `${capital(some(LANDFORM_WORDS[landform]))} ${landform === 'islands' ? 'come' : 'comes'} with the sea.`,
    };
  const refused = waterRefusal(water, place);
  if (refused) return refused;
  const row = CLIMATE_TABLE[place.climate];
  if (!row.landforms[landform])
    return absent(7, { landform }, LANDFORM_WORDS[landform]);
  if (!row.waters[water]) return absent(8, { water }, WATER_WORDS[water]);
  if (!row.settlements.includes(settlement))
    return absent(9, { settlement }, SETTLEMENT_WORDS[settlement]);
  if (!canMake(landform, water, settlement))
    return {
      rank: 10,
      reason: () =>
        `${capital(some(LANDFORM_WORDS[landform]))} ${water === 'none' ? 'needs water' : `cannot have ${some(WATER_WORDS[water])}`}.`,
    };
  return undefined;
}

/** What a rule reads of a place: places of one kind have the same sites. */
export const kindOf = (place: IPlace): string =>
  `${place.climate} ${place.airless} ${place.world?.waterless ?? false} ${[-5, 0, 100].filter((c) => place.celsius >= c).length}`;

/** One place of each kind at each latitude: the others answer alike. */
export function kindsOfPlaces(
  choices: SiteChoices,
  facts?: IClimateFacts,
): readonly IPlace[] {
  const all = facts
    ? worldsOf(facts).flatMap(placesOf)
    : openPlaces(choices.latitude ?? 'temperate');
  return Array.from(
    new Map(all.map((p) => [`${p.latitude} ${kindOf(p)}`, p])).values(),
  );
}

type Site = readonly [Landform, SiteWater, Settlement];
/** Every combination asked at the places of a kind, kept for one question. */
export type Asked = Map<
  string,
  readonly { readonly site: Site; readonly miss?: IBroken }[]
>;

/** The pairs of landform and water, with a settlement, that these choices leave at a place. */
export function fitting(
  place: IPlace,
  choices: SiteChoices,
  size: IBoardSize,
  asked: Asked,
): {
  readonly sites: readonly Site[];
  /** The rule that the nearest miss broke. */
  readonly nearest?: IBroken;
} {
  const key = `${kindOf(place)} ${size.radius} ${size.halfWidth}`;
  let all = asked.get(key);
  if (!all) {
    // What cannot be made anywhere is never chosen, and no reason may come from it.
    const settlements = SETTLEMENTS.filter((s) => !unmade({ settlement: s }));
    all = LANDFORMS.filter((l) => !unmade({ landform: l })).flatMap(
      (landform) =>
        SITE_WATERS.filter((w) => !unmade({ water: w })).flatMap((water) =>
          settlements.map((settlement) => ({
            site: [landform, water, settlement] as const,
            miss: broken(place, landform, water, settlement, size),
          })),
        ),
    );
    asked.set(key, all);
  }
  const sites: Site[] = [];
  let nearest: IBroken | undefined;
  for (const { site, miss } of all) {
    const [landform, water, settlement] = site;
    if (
      (choices.landform
        ? choices.landform !== landform
        : BY_NAME_ONLY.has(landform)) ||
      (choices.water && choices.water !== water) ||
      (choices.settlement && choices.settlement !== settlement)
    )
      continue;
    if (!miss) sites.push(site);
    else if (miss.rank > (nearest?.rank ?? 0)) nearest = miss;
  }
  return { sites, nearest };
}

/** A choice the generator cannot make on any map, as a sentence. */
export function unmade({
  landform,
  water,
  settlement,
}: SiteChoices): string | undefined {
  const no = (word: string) => `${capital(some(word))} cannot be made yet.`;
  if (landform && !SITE_WATERS.some((w) => canMake(landform, w)))
    return no(LANDFORM_WORDS[landform]);
  if (water && !LANDFORMS.some((l) => canMake(l, water)))
    return no(WATER_WORDS[water]);
  if (
    settlement &&
    !LANDFORMS.some((l) => SITE_WATERS.some((w) => canMake(l, w, settlement)))
  )
    return no(SETTLEMENT_WORDS[settlement]);
  return undefined;
}

/**
 * Why none of `places`, all there are on the world or without one, has all of
 * these choices; nothing when one has.
 */
export function refusalOf(
  places: readonly IPlace[],
  choices: SiteChoices,
  size: IBoardSize,
  asked: Asked,
): string | undefined {
  const notYet = unmade(choices);
  if (notYet) return notYet;
  const { climate, latitude } = choices;
  const ofClimate = places.filter((p) => !climate || p.climate === climate);
  if (ofClimate.length === 0) return `This world has no ${climate} climate.`;
  let nearest: IBroken | undefined;
  const seen = new Set<string>();
  for (const place of ofClimate) {
    // Where there is no planet every latitude is alike.
    if (latitude && place.latitude !== latitude) continue;
    if (seen.has(kindOf(place))) continue;
    seen.add(kindOf(place));
    const found = fitting(place, choices, size, asked);
    if (found.sites.length > 0) return undefined;
    if (found.nearest && found.nearest.rank > (nearest?.rank ?? 0))
      nearest = found.nearest;
  }
  // No place at this latitude is of the climate.
  if (!nearest)
    return `No site with these choices has ${some(`${climate} climate`)}.`;
  const { lacks } = nearest;
  // The world alone may have the value: then an earlier choice is in the way.
  const others = Object.values(choices).filter(Boolean).length > 1;
  if (lacks && !climate && others && !refusalOf(places, lacks, size, asked))
    return nearest
      .reason()
      .replace(OF_THIS_WORLD, 'No site with these choices');
  return nearest.reason(climate);
}
