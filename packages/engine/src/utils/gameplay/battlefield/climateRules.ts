/**
 * What the climate, the size of the map and nature allow: the places a world
 * has and the rules a site must keep. `refusalOf` is the one answer both
 * `siteOptions` and `siteProfile` give.
 */
import type {
  IClimateFacts,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';

import {
  type Landform,
  type Latitude,
  type Settlement,
  type SiteClimate,
  type SiteWater,
  LANDFORMS,
  LATITUDES,
  SETTLEMENTS,
  SITE_WATERS,
} from '@/types/battlefield/SiteProfile';

import { clamp, streamOf, usual } from './climateDraws';
import {
  BANDS,
  CLIMATE_TABLE,
  DRAWN,
  NO_GROUND,
  USUAL_CELSIUS,
  USUAL_WATER,
  WIDE,
} from './climateTable';
import { canMake } from './ground';

/** What holds for every site of a world. */
export interface IWorld {
  readonly noAir: boolean;
  readonly toxic: boolean;
  /** At the equator, recorded or else drawn once for the world. */
  readonly equator: number;
  /** Percent of the surface under water, recorded or else drawn once. */
  readonly share: number;
  readonly waterless: boolean;
}

export function worldOf(facts: IClimateFacts): IWorld {
  const drawn = (what: string) => streamOf(facts.id, 'planet', what);
  return {
    noAir:
      NO_GROUND.includes(facts.kind) ||
      facts.pressure === 'vacuum' ||
      facts.pressure === 'trace',
    toxic: facts.taint?.startsWith('toxic') ?? false,
    equator: facts.celsius ?? usual(USUAL_CELSIUS, drawn('celsius')),
    share: facts.water ?? usual(USUAL_WATER, drawn('water')),
    waterless: facts.water === 0,
  };
}

/** A place on a world: what decides which landforms, waters and settlements it can have. */
export interface IPlace {
  readonly latitude: Latitude;
  /** 0 to 10, the draw of the temperature. */
  readonly warmth: number;
  readonly climate: SiteClimate;
  readonly celsius: number;
  readonly moisture: number;
  /** °C and moisture before a chosen climate moved them into its range. */
  readonly natural: {
    readonly celsius: number;
    readonly moisture: number;
  };
  readonly airless: boolean;
}

/** The place of these draws; `rain` is 0 to 70, the draw of the moisture. */
export function placeOf(
  world: IWorld,
  chosen: SiteClimate | undefined,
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
  const climate =
    chosen ??
    (volcanic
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
            })!);
  const when = chosen && CLIMATE_TABLE[chosen].when;
  return {
    latitude,
    warmth,
    climate,
    celsius: when ? clamp(celsius, when.celsius) : celsius,
    moisture: when ? clamp(moisture, when.moisture) : moisture,
    natural: { celsius, moisture },
    airless: climate === 'airless' || (climate === 'volcanic' && world.noAir),
  };
}

/** Every kind of place the draws and these choices can give. */
export function placesOf(world: IWorld, choices: SiteChoices): IPlace[] {
  // Moisture decides a climate only by these bounds.
  const base = 20 + Math.floor((world.share * 55) / 100);
  const rains = choices.climate
    ? [35]
    : [0, 70, ...[20, 35, 50, 70].map((bound) => bound - base + 35)].filter(
        (rain) => rain >= 0 && rain <= 70,
      );
  const places = new Map<string, IPlace>();
  for (const latitude of choices.latitude ? [choices.latitude] : LATITUDES)
    for (let warmth = 0; warmth <= 10; warmth++)
      for (const volcanic of choices.climate ? [false] : [false, true])
        for (const rain of rains) {
          const place = placeOf(
            world,
            choices.climate,
            latitude,
            warmth,
            rain,
            volcanic,
          );
          places.set(`${latitude} ${warmth} ${place.climate}`, place);
        }
  return Array.from(places.values());
}

export const isCoastal = (landform: Landform): boolean =>
  landform === 'coast' || landform === 'islands';
const isSea = (water: SiteWater): boolean =>
  water === 'sea' || water === 'frozen_sea';

const LANDFORM_WORDS: Record<Landform, string> = {
  plain: 'plain',
  hills: 'hills',
  mountains: 'mountains',
  valley: 'valley',
  canyon: 'canyon',
  coast: 'coast',
  islands: 'islands',
  crater_field: 'crater field',
};
const WATER_WORDS: Record<SiteWater, string> = {
  none: 'dry ground',
  dry_bed: 'dry bed',
  lake: 'lake',
  river: 'river',
  sea: 'sea',
  frozen_lake: 'frozen lake',
  frozen_river: 'frozen river',
  frozen_sea: 'frozen sea',
};
const SETTLEMENT_WORDS: Record<Settlement, string> = {
  none: 'open country',
  outpost: 'outpost',
  farmland: 'farmland',
  village: 'village',
  town: 'town',
  city: 'city',
  industrial: 'industrial area',
  spaceport: 'spaceport',
};
/** "a lake", "an outpost"; words that take no article stand alone. */
const some = (word: string): string =>
  /^(hills|mountains|islands|farmland|dry ground|open country)$/.test(word)
    ? word
    : `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
const capital = (words: string): string =>
  words[0]!.toUpperCase() + words.slice(1);

/** A rule broken: `rank` is higher for a rule that is asked later. */
interface IBroken {
  readonly rank: number;
  /** Written only when asked for: most rules broken are never read. */
  readonly reason: () => string;
}

/** The first rule that keeps water from a place. */
function waterRefusal(
  water: SiteWater,
  place: IPlace,
  waterless: boolean,
): IBroken | undefined {
  if (water === 'none') return undefined;
  if (water === 'dry_bed')
    return place.airless
      ? { rank: 3, reason: () => 'There is no dry bed without air.' }
      : undefined;
  if (place.airless)
    return { rank: 3, reason: () => 'There is no liquid water without air.' };
  if (place.celsius >= 100)
    return {
      rank: 4,
      reason: () => 'No water stays liquid at 100 °C or more.',
    };
  if (waterless) return { rank: 5, reason: () => 'This world has no water.' };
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

/** The first rule these values break at a place; nothing for a site that is allowed. */
function broken(
  place: IPlace,
  landform: Landform,
  water: SiteWater,
  settlement: Settlement,
  { climate }: SiteChoices,
  radius: number,
  waterless: boolean,
): IBroken | undefined {
  if (radius < WIDE && (landform === 'mountains' || isCoastal(landform))) {
    return {
      rank: 1,
      reason: () =>
        `${landform === 'coast' ? 'A coast needs' : `${capital(LANDFORM_WORDS[landform])} need`} a map of radius ${WIDE} or more.`,
    };
  }
  if (isCoastal(landform) !== isSea(water))
    return {
      rank: 2,
      reason: () =>
        isSea(water)
          ? 'The sea comes with the coast.'
          : `${capital(some(LANDFORM_WORDS[landform]))} ${landform === 'islands' ? 'come' : 'comes'} with the sea.`,
    };
  // A chosen climate brings its own water to a world without.
  const refused = waterRefusal(water, place, waterless && !climate);
  if (refused) return refused;
  const row = CLIMATE_TABLE[place.climate];
  const absent = (rank: number, word: string): IBroken => ({
    rank,
    reason: () =>
      climate
        ? `${capital(some(climate))} site has no ${word}.`
        : `No site of this world has ${some(word)}.`,
  });
  if (!row.landforms[landform]) return absent(7, LANDFORM_WORDS[landform]);
  if (!row.waters[water]) return absent(8, WATER_WORDS[water]);
  if (!row.settlements.includes(settlement))
    return absent(9, SETTLEMENT_WORDS[settlement]);
  if (!canMake(landform, water, settlement))
    return {
      rank: 10,
      reason: () =>
        `${capital(some(LANDFORM_WORDS[landform]))} ${water === 'none' ? 'needs water' : `cannot have ${some(WATER_WORDS[water])}`}.`,
    };
  return undefined;
}

/** The pairs of landform and water, with a settlement, that these choices leave at a place. */
export function fitting(
  place: IPlace,
  choices: SiteChoices,
  radius: number,
  waterless: boolean,
): {
  readonly sites: readonly (readonly [Landform, SiteWater, Settlement])[];
  /** The rule that the nearest miss broke. */
  readonly nearest?: IBroken;
} {
  const sites: [Landform, SiteWater, Settlement][] = [];
  let nearest: IBroken | undefined;
  for (const landform of choices.landform ? [choices.landform] : LANDFORMS)
    for (const water of choices.water ? [choices.water] : SITE_WATERS)
      for (const settlement of choices.settlement
        ? [choices.settlement]
        : SETTLEMENTS) {
        const miss = broken(
          place,
          landform,
          water,
          settlement,
          choices,
          radius,
          waterless,
        );
        if (!miss) sites.push([landform, water, settlement]);
        else if (miss.rank > (nearest?.rank ?? 0)) nearest = miss;
      }
  return { sites, nearest };
}

/** A choice the generator cannot make anywhere, as a sentence. */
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

/** What a rule reads of a place: places of one kind have the same sites. */
export const kindOf = ({ climate, airless, celsius }: IPlace): string =>
  `${climate} ${airless} ${[-5, 0, 100].filter((c) => celsius >= c).length}`;

/** Why no site of a world has all of these choices; nothing when one has. */
export function refusalOf(
  world: IWorld,
  choices: SiteChoices,
  radius: number,
): string | undefined {
  const notYet = unmade(choices);
  if (notYet) return notYet;
  let nearest: IBroken | undefined;
  const asked = new Set<string>();
  for (const place of placesOf(world, choices)) {
    if (asked.has(kindOf(place))) continue;
    asked.add(kindOf(place));
    const found = fitting(place, choices, radius, world.waterless);
    if (found.sites.length > 0) return undefined;
    if (found.nearest && found.nearest.rank > (nearest?.rank ?? 0))
      nearest = found.nearest;
  }
  return nearest?.reason();
}
