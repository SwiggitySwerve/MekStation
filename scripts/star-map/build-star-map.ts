import type {
  PlanetPressure,
  PlanetTaint,
} from '../../packages/engine/src/types/starmap/StarSystem';
/** Turns MegaMek's system and faction files into the star map's one file. */
import type {
  IStarMapFile,
  StarMapBody,
  StarMapDiplomacyRow,
  StarMapFactionFacts,
  StarMapFactionRow,
  StarMapWorldRow,
} from '../../packages/play/src/lib/starmap/starMapFile';

import { extremeTemperature } from '../../packages/engine/src/types/gameplay/EnvironmentalConditions';
import { HiringHallLevel } from '../../packages/engine/src/types/starmap/StarSystem';
import { recruitShare } from '../../packages/play/src/lib/campaign/markets/recruitShare';

/** Many fields are either a value or a value with the book it comes from. */
type Sourced<T> = T | { readonly source?: string; readonly value: T };

interface ISourceEvent {
  readonly date: string;
  /** What the planet is called from this day on. */
  readonly name?: Sourced<string>;
  readonly faction?: Sourced<string | readonly string[]>;
  readonly population?: Sourced<number>;
  readonly socioIndustrial?: Sourced<string>;
  readonly hpg?: Sourced<string>;
  /** A hall the source names, which the score below does not overrule. */
  readonly hiringHall?: Sourced<string>;
}

interface ISourcePlanet {
  readonly name?: Sourced<string>;
  readonly sysPos?: Sourced<number>;
  readonly gravity?: Sourced<number>;
  readonly pressure?: Sourced<string>;
  readonly atmosphere?: Sourced<string>;
  readonly temperature?: Sourced<number>;
  readonly water?: Sourced<number>;
  readonly lifeForm?: Sourced<string>;
  readonly type?: Sourced<string>;
  readonly event?: readonly ISourceEvent[];
}

export interface ISourceSystem {
  readonly id: string;
  readonly xcood: number;
  readonly ycood: number;
  readonly primarySlot?: Sourced<number>;
  readonly spectralType?: Sourced<string>;
  /** Recharge stations built and lost, by date. */
  readonly event?: readonly {
    readonly date: string;
    readonly nadirCharge?: Sourced<boolean>;
    readonly zenithCharge?: Sourced<boolean>;
  }[];
  readonly planet?: readonly ISourcePlanet[];
}

export interface ISourceFaction {
  readonly key: string;
  readonly name: string;
  readonly nameChanges?: Readonly<Record<string, string>>;
  /** Named by a system's id in the source. */
  readonly capital?: string;
  readonly capitalChanges?: Readonly<Record<string, string>>;
  readonly tags?: readonly string[];
  readonly yearsActive?: readonly {
    readonly start?: number;
    readonly end?: number;
  }[];
  readonly usesMercenaries?: Readonly<Record<string, boolean>>;
  readonly color?: {
    readonly red: number;
    readonly green: number;
    readonly blue: number;
  };
}

/** A day as the source writes it: text, or a date to YAML 1.1. */
type SourceDay = string | Date;

interface ISourceParty {
  readonly factions: readonly string[];
  readonly start?: SourceDay;
  readonly end?: SourceDay;
}

interface ISourceConflict {
  readonly start?: SourceDay;
  readonly end?: SourceDay;
  readonly parties: readonly ISourceParty[];
}

/** One file of universe/factionDiplomacy (FactionDiplomacyLoader.java:59-123). */
export interface ISourceDiplomacy {
  readonly wars?: readonly ISourceConflict[];
  readonly alliances?: readonly ISourceConflict[];
  readonly rivalries?: readonly ISourceParty[];
  readonly neutralFactions?: readonly {
    readonly faction: string;
    readonly exceptions?: readonly ISourceParty[];
  }[];
  readonly containedFactions?: readonly {
    readonly host: string;
    readonly contained: string;
    readonly start?: SourceDay;
    readonly end?: SourceDay;
    readonly fraction?: number;
    readonly opponents?: readonly string[];
  }[];
}

/** Factions the rules name that may hold no system. */
const LANDLESS_SIDES = ['BAN', 'PIR', 'REB', 'MERC'];

/**
 * Nothing older is kept. A campaign dated earlier shows the map of
 * STAR_MAP_SNAPSHOT_YEAR.
 */
const FIRST_YEAR = 2750;

/**
 * Systems of the first, 40-system map whose id or name differs from the
 * source. Campaigns and contracts are saved with them.
 */
const KEPT_NAMES: Readonly<
  Record<string, { readonly id: string; readonly name: string }>
> = {
  'Atreus (FWL)': { id: 'atreus', name: 'Atreus' },
  'Canopus IV': { id: 'canopus', name: 'Canopus' },
  Solaris: { id: 'solaris-vii', name: 'Solaris VII' },
  Marik: { id: 'marik-system', name: 'Marik' },
};

/**
 * Two systems of the first map that no BattleTech source has. A saved
 * campaign may be at one, so they keep an id and a place; nobody can travel
 * to them. [id, name, x, y, owner]
 */
const RETIRED = [
  ['alpha-coronis', 'Alpha Coronis', 320, -320, 'IND'],
  ['black-brian', 'Black Brian', -40, 280, 'CLAN'],
] as const;

/** Codes that systems use and the faction files do not have. */
const FACTION_ALIASES: Readonly<Record<string, string>> = { CEI: 'IE' };

const RATING = /^[ABCDF]$/;

function valueOf<T>(field: Sourced<T> | undefined): T | undefined {
  return typeof field === 'object' && field !== null && 'value' in field
    ? field.value
    : field;
}

export function systemSlug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const dayNumber = (date: string): number => Number(date.replaceAll('-', ''));

/**
 * `changes` as a flat list of day and value, repeats left out. What held when
 * the map begins gets day 0.
 */
function timeline(
  changes: readonly (readonly [day: number, value: number])[],
): number[] {
  const first = FIRST_YEAR * 10_000 + 101;
  const kept: [number, number][] = [];
  for (const [day, value] of changes) {
    if (day <= first) kept.splice(0, kept.length, [0, value]);
    else if (kept.at(-1)?.[1] !== value) kept.push([day, value]);
  }
  return kept.flat();
}

/** A table that gives each distinct entry a number, in order of first use. */
class Table<T> {
  readonly entries: T[] = [];
  private readonly indexes = new Map<string, number>();

  indexOf(entry: T): number {
    const key = JSON.stringify(entry);
    let index = this.indexes.get(key);
    if (index === undefined) {
      index = this.entries.push(entry) - 1;
      this.indexes.set(key, index);
    }
    return index;
  }
}

/**
 * The planet's events by day, one for each day. Where entries of a day give the
 * same field, one that names a book or says canon wins, else the later in the
 * file.
 */
function sortedEvents(planet: ISourcePlanet): readonly ISourceEvent[] {
  const byDay = new Map<number, Record<string, unknown>>();
  for (const event of planet.event ?? []) {
    const day = dayNumber(event.date);
    const merged = byDay.get(day) ?? {};
    for (const [field, value] of Object.entries(event)) {
      if (isPublished(merged[field]) && !isPublished(value)) continue;
      merged[field] = value;
    }
    byDay.set(day, merged);
  }
  return [...byDay]
    .sort(([a], [b]) => a - b)
    .map(([, event]) => event as unknown as ISourceEvent);
}

/**
 * The star's class as the map writes it (StarType.java:217-236). The pinned
 * data has no class past M; another one stops the build.
 */
function starOf(system: ISourceSystem): number {
  const type = valueOf(system.spectralType) ?? '';
  const [, spectral, subtype] =
    /^([OBAFGKM])(\d(?:\.\d+)?)(?:I|V|a|b)+$/.exec(type) ?? [];
  if (!spectral) throw new Error(`Unknown star "${type}" of ${system.id}`);
  return 'OBAFGKM'.indexOf(spectral) * 10 + Number(subtype);
}

/**
 * Whether a recharge station stands at either jump point, by day; none before
 * the first (PlanetarySystem.java:651-664, 853-865).
 */
function stationChanges(system: ISourceSystem): number[] {
  let nadir = false;
  let zenith = false;
  const changes = timeline(
    [...(system.event ?? [])]
      .sort((a, b) => dayNumber(a.date) - dayNumber(b.date))
      .map((event) => {
        nadir = valueOf(event.nadirCharge) ?? nadir;
        zenith = valueOf(event.zenithCharge) ?? zenith;
        return [dayNumber(event.date), nadir || zenith ? 1 : 0] as const;
      }),
  );
  // "None" at the start needs no entry.
  return changes[1] === 0 ? changes.slice(2) : changes;
}

/**
 * Who owns the system: the owners of all its planets together, without
 * "Abandoned" beside a real one (MekHQ PlanetarySystem.java:322-335).
 */
function ownerChanges(
  system: ISourceSystem,
  codes: (event: ISourceEvent) => readonly string[] | undefined,
): readonly (readonly [number, readonly string[]])[] {
  const planets = (system.planet ?? []).map((planet) =>
    sortedEvents(planet).flatMap((event) => {
      const owners = codes(event);
      return owners ? [{ day: dayNumber(event.date), owners }] : [];
    }),
  );
  const days = [...new Set(planets.flat().map(({ day }) => day))].sort(
    (a, b) => a - b,
  );
  return days.map((day) => {
    const owners = new Set(
      planets.flatMap(
        (changes) =>
          changes.findLast((change) => change.day <= day)?.owners ?? [],
      ),
    );
    if (owners.size > 1) owners.delete('ABN');
    return [day, [...owners].sort()] as const;
  });
}

/**
 * Technology, industry, output, raw materials and farming
 * (SocioIndustrialData.java:242-287). The source writes raw materials third.
 */
function ratingsOf(text: string): string | undefined {
  const [tech, industry, materials, output, agriculture] = text
    .split('-')
    .map((part) => part.trim().toUpperCase());
  if (agriculture === undefined) return undefined;
  const letter = (rating: string): string =>
    rating === 'X' ? 'F' : RATING.test(rating) ? rating : 'C';
  const techLetter =
    tech === 'X' || tech === 'R' || tech === 'REGRESSED'
      ? 'R'
      : tech === 'ADV' || tech === 'ADVANCED'
        ? 'V'
        : letter(tech);
  const rest = [industry, output, materials, agriculture].map(letter);
  return `${techLetter}${rest.join('')}`;
}

/** The recorded population, by day. */
const populationOf = (
  events: readonly ISourceEvent[],
): (readonly [day: number, people: number])[] =>
  events.flatMap((event) => {
    const value = valueOf(event.population);
    return value === undefined || value === null
      ? []
      : [[dayNumber(event.date), value] as const];
  });

/** A count that moves the share of applicants this much is kept. */
const RECRUIT_SHARE_STEP = 0.1;
/** The share does not depend on the month past its floor of one roll. */
const shareOf = (people: number): number => recruitShare(people, 31);

/**
 * Population to two digits, and only when it changed by half or more, or moved
 * the share of applicants by more than a tenth, against the last one kept.
 */
function populationChanges(
  people: readonly (readonly [day: number, people: number])[],
): readonly (readonly [number, number])[] {
  const kept: [number, number][] = [];
  for (const [day, value] of people) {
    const last = kept.at(-1)?.[1];
    if (
      last === undefined ||
      (value === 0) !== (last === 0) ||
      value > last * 1.5 ||
      value < last / 1.5 ||
      Math.abs(shareOf(value) - shareOf(last)) > RECRUIT_SHARE_STEP
    ) {
      kept.push([day, Number(value.toPrecision(2))]);
    }
  }
  return kept;
}

/**
 * The people of all planets together on each day one of them is counted anew
 * (MekHQ PlanetarySystem.java:537-540).
 */
function systemPopulation(
  system: ISourceSystem,
): readonly (readonly [day: number, people: number])[] {
  const planets = (system.planet ?? []).map((planet) =>
    populationOf(sortedEvents(planet)),
  );
  const days = [...new Set(planets.flat().map(([day]) => day))].sort(
    (a, b) => a - b,
  );
  return days.map((day) => [
    day,
    planets.reduce(
      (sum, of) => sum + (of.findLast(([since]) => since <= day)?.[1] ?? 0),
      0,
    ),
  ]);
}

/**
 * The names of the main planet by day (MekHQ PlanetarySystem.getName), `name`
 * standing where it is called what its own entry says.
 */
function nameChanges(
  planet: ISourcePlanet | undefined,
  name: string,
): (number | string)[] {
  const first = FIRST_YEAR * 10_000 + 101;
  const own = valueOf(planet?.name);
  let kept: [number, string][] = [];
  for (const event of planet ? sortedEvents(planet) : []) {
    const called = valueOf(event.name);
    if (!called) continue;
    const next = called === own ? name : called;
    const day = dayNumber(event.date);
    if (day <= first) kept = [[0, next]];
    else if ((kept.at(-1)?.[1] ?? name) !== next) kept.push([day, next]);
  }
  // Nothing to say while the row's own name holds from the start.
  return (kept[0]?.[1] === name ? kept.slice(1) : kept).flat();
}

/** What HPG stations and technology score (Planet.java:787-808). */
const HPG_SCORE: Readonly<Record<string, number>> = { A: 5, B: 3, C: 1, D: 1 };
const TECH_SCORE: Readonly<Record<string, number>> = {
  V: 5,
  A: 3,
  B: 3,
  C: 1,
  D: 1,
};

/**
 * A planet's hiring hall on the day its events have reached `now`
 * (Planet.java:740-785): the one the source names, else by who holds the planet
 * and what it scores.
 */
function hallOn(
  now: ISourceEvent,
  tagsOf: (code: string) => readonly string[],
): HiringHallLevel {
  const named = valueOf(now.hiringHall);
  const stated = named ? HiringHallLevel[named as HallName] : undefined;
  if (stated) return stated;
  if (!valueOf(now.population)) return HiringHallLevel.NONE;
  const owners = valueOf(now.faction) ?? [];
  const tags = (typeof owners === 'string' ? [owners] : owners).flatMap(tagsOf);
  if (tags.includes('PIRATE') || tags.includes('CHAOS'))
    return HiringHallLevel.QUESTIONABLE;
  if (tags.includes('CLAN') || tags.includes('INACTIVE'))
    return HiringHallLevel.NONE;
  const ratings = ratingsOf(valueOf(now.socioIndustrial) ?? '');
  const score =
    (HPG_SCORE[valueOf(now.hpg) ?? ''] ?? 0) +
    (TECH_SCORE[ratings?.charAt(0) ?? ''] ?? 0);
  // Planet.java:776-785.
  return score > 9
    ? HiringHallLevel.GREAT
    : score > 6
      ? HiringHallLevel.STANDARD
      : score > 4
        ? HiringHallLevel.MINOR
        : HiringHallLevel.NONE;
}

type HallName = keyof typeof HiringHallLevel;

const PRESSURES: Readonly<Record<string, PlanetPressure | 'standard'>> = {
  VACUUM: 'vacuum',
  TRACE: 'trace',
  // An older name of thin air (MegaMek 48fcb2f64 Atmosphere.java:132).
  LOW: 'thin',
  THIN: 'thin',
  STANDARD: 'standard',
  HIGH: 'high',
  VERY_HIGH: 'very_high',
};
// No air at all is not a taint (AtmosphericTaint.java:180-186).
const BREATHABLE = ['BREATHABLE', 'NONE'];

/** What MekHQ takes where no temperature is recorded (Planet.java:82). */
const UNRECORDED_TEMPERATURE = -100;

/**
 * The air of a system's main planet: nothing where it is standard and
 * breathable or not recorded (Planet.java:641-678) and neither extremely hot
 * nor cold. The source dates none of it. A system without a main planet has no
 * air to read (AtBDynamicScenarioFactory.java:2134).
 */
function airOf(
  planet: ISourcePlanet | undefined,
): Exclude<StarMapWorldRow[11], 0> {
  if (!planet) return undefined;
  if (
    planet.event?.some(
      (event) =>
        'pressure' in event || 'atmosphere' in event || 'temperature' in event,
    )
  )
    throw new Error('The air of a planet changes by date');
  // Neither is on record: kept apart from ordinary air.
  const unrecorded =
    valueOf(planet.pressure) === undefined &&
    valueOf(planet.atmosphere) === undefined;
  const pressure = PRESSURES[valueOf(planet.pressure) ?? 'STANDARD'];
  if (!pressure)
    throw new Error(`Unknown pressure ${valueOf(planet.pressure)}`);
  const air = valueOf(planet.atmosphere) ?? 'BREATHABLE';
  const breathable = BREATHABLE.includes(air);
  if (!breathable && !/^(TAINTED|TOXIC)_(CAUSTIC|POISON|FLAME)$/.test(air))
    throw new Error(`Unknown air ${air}`);
  const taint = air.toLowerCase() as PlanetTaint;
  const celsius = valueOf(planet.temperature) ?? UNRECORDED_TEMPERATURE;
  const recorded = unrecorded ? null : pressure;
  if (extremeTemperature(celsius) !== 'normal')
    return [recorded, breathable ? 0 : taint, celsius];
  if (!breathable) return [recorded, taint];
  return recorded === 'standard' ? undefined : [recorded];
}

/** The source's letters of HPG_CLASSES, in its order. */
const HPG_WORDS = ['X', 'D', 'C', 'B', 'A'];

function hpgRank(word: string): number {
  const rank = HPG_WORDS.indexOf(word);
  if (rank === -1) throw new Error(`Unknown HPG station ${word}`);
  return rank;
}

/**
 * The system's HPG stations by day, as `IStarMapFile.hpg` keeps them: the main
 * planet's, and the best of all its planets (MekHQ PlanetarySystem.java:
 * 594-602) where that is another. Nothing where no planet ever has an entry
 * that says more than the default, no station and no book.
 */
function stationsOf(
  system: ISourceSystem,
  main: ISourcePlanet | undefined,
): IStarMapFile['hpg'][number] | undefined {
  const planets = (system.planet ?? []).map((planet) => ({
    planet,
    changes: sortedEvents(planet).flatMap((event) => {
      const word = valueOf(event.hpg);
      return word === undefined
        ? []
        : [
            {
              day: dayNumber(event.date),
              rank: hpgRank(word),
              published: isPublished(event.hpg) ? 1 : 0,
            },
          ];
    }),
  }));
  const own = planets.find(({ planet }) => planet === main)?.changes ?? [];
  // A start of "none, no book" needs no entry.
  const trimmed = (changes: number[]): number[] =>
    changes[1] === 0 ? changes.slice(2) : changes;
  const planet = trimmed(
    timeline(
      own.map(({ day, rank, published }) => [day, rank * 2 + published]),
    ),
  );
  const ranks = trimmed(
    timeline(own.map(({ day, rank }) => [day, rank] as const)),
  );
  const days = [
    ...new Set(planets.flatMap(({ changes }) => changes.map(({ day }) => day))),
  ].sort((a, b) => a - b);
  const best = trimmed(
    timeline(
      days.map((day) => [
        day,
        Math.max(
          0,
          ...planets.map(
            ({ changes }) =>
              changes.findLast((change) => change.day <= day)?.rank ?? 0,
          ),
        ),
      ]),
    ),
  );
  const id = systemId(system.id);
  if (JSON.stringify(best) !== JSON.stringify(ranks)) return [id, planet, best];
  return planet.length > 0 ? [id, planet] : undefined;
}

/** The source's words, in the order of PLANET_LIFE and PLANET_KINDS. */
const LIFE_WORDS = [
  'NONE',
  'MICROBE',
  'PLANT',
  'INSECT',
  'FISH',
  'AMPHIBIAN',
  'REPTILE',
  'BIRD',
  'MAMMAL',
];
const KIND_WORDS = [
  'TERRESTRIAL',
  'DWARF_TERRESTRIAL',
  'GIANT_TERRESTRIAL',
  'GAS_GIANT',
  'ICE_GIANT',
  'ASTEROID_BELT',
];

/** The source's names of PLANET_PUBLISHABLE, in its order. */
const PUBLISHABLE_FIELDS = [
  'gravity',
  'pressure',
  'atmosphere',
  'temperature',
  'water',
  'lifeForm',
] as const;

/** Sources that are not a book: the data team's own values and fan material. */
const NOT_A_BOOK = /non-?canon|sucs|^(curated|assumption)/i;

/** Whether the field names a book, or says "canon". A bare value does not. */
function isPublished(field: Sourced<unknown>): boolean {
  if (typeof field !== 'object' || field === null || !('source' in field))
    return false;
  const source = String(field.source ?? '').trim();
  return source !== '' && !NOT_A_BOOK.test(source);
}

/**
 * The rest of the main planet's facts, and which facts a book publishes. No
 * recorded temperature stays nothing here, unlike in `airOf`.
 */
function bodyOf(planet: ISourcePlanet): StarMapBody {
  if (
    planet.event?.some(
      (event) => 'water' in event || 'lifeForm' in event || 'type' in event,
    )
  )
    throw new Error('A fact of a planet changes by date');
  const word = valueOf(planet.lifeForm);
  const life = word === undefined ? null : LIFE_WORDS.indexOf(word);
  if (life === -1) throw new Error(`Unknown life ${word}`);
  const kind = KIND_WORDS.indexOf(valueOf(planet.type) ?? '');
  if (kind === -1) throw new Error(`Unknown kind ${valueOf(planet.type)}`);
  const published = PUBLISHABLE_FIELDS.reduce(
    (bits, field, bit) =>
      isPublished(planet[field]) ? bits | (1 << bit) : bits,
    0,
  );
  return [
    valueOf(planet.temperature) ?? null,
    valueOf(planet.water) ?? null,
    life,
    kind,
    published,
  ];
}

/** The end of a world's row: the air, then the main planet. */
function planetColumns(
  planet: ISourcePlanet | undefined,
): readonly [] | readonly [NonNullable<StarMapWorldRow[11]>, StarMapBody] {
  return planet ? [airOf(planet) ?? 0, bodyOf(planet)] : [];
}

/** The best hall of any of the system's planets (PlanetarySystem.java:605-613). */
function hallChanges(
  system: ISourceSystem,
  tagsOf: (code: string) => readonly string[],
): number[] {
  const planets = (system.planet ?? []).map((planet) => {
    let now: ISourceEvent = { date: '' };
    return sortedEvents(planet).map((event) => {
      now = { ...now, ...event };
      return { day: dayNumber(event.date), hall: hallOn(now, tagsOf) };
    });
  });
  const days = [...new Set(planets.flat().map(({ day }) => day))].sort(
    (a, b) => a - b,
  );
  const changes = timeline(
    days.map((day) => [
      day,
      Math.max(
        HiringHallLevel.NONE,
        ...planets.map(
          (of) =>
            of.findLast((change) => change.day <= day)?.hall ??
            HiringHallLevel.NONE,
        ),
      ),
    ]),
  );
  // "None" at the start needs no entry.
  return changes[1] === HiringHallLevel.NONE ? changes.slice(2) : changes;
}

const systemId = (sourceId: string): string =>
  KEPT_NAMES[sourceId]?.id ?? systemSlug(sourceId);

/** A faction's entries by year, the earliest first. */
const byYear = (changes: Readonly<Record<string, string>> = {}) =>
  Object.entries(changes)
    .map(([year, value]): [number, string] => [Number(year), value])
    .sort(([a], [b]) => a - b);

function factsRow(faction: ISourceFaction): StarMapFactionFacts {
  const years = faction.yearsActive ?? [];
  return [
    faction.key,
    // MekHQ takes the first start and the last end (Faction.java, Faction2).
    years[0]?.start ?? 0,
    years.at(-1)?.end ?? 0,
    faction.tags ?? [],
    Object.entries(faction.usesMercenaries ?? {})
      .map(([year, hires]): [number, 0 | 1] => [Number(year), hires ? 1 : 0])
      .sort(([a], [b]) => a - b),
  ];
}

/** A day as a number, 0 for no bound. */
const boundOf = (day: SourceDay | undefined): number =>
  day === undefined
    ? 0
    : dayNumber(
        day instanceof Date ? day.toISOString().slice(0, 10) : String(day),
      );

/**
 * The files' rows, in file order. A party's own dates override its entry's,
 * and a code no faction file has is left out (FactionDiplomacyLoader.java:
 * 193-258).
 */
function diplomacyRows(
  files: readonly ISourceDiplomacy[],
  isKnown: (code: string) => boolean,
): readonly StarMapDiplomacyRow[] {
  const rows: StarMapDiplomacyRow[] = [];
  const add = (
    kind: 'war' | 'alliance' | 'rivalry' | 'exception',
    party: ISourceParty,
    entry: { start?: SourceDay; end?: SourceDay } = {},
    first: readonly string[] = [],
  ): void => {
    const codes = party.factions.filter(isKnown);
    if (first.length + codes.length < 2) return;
    rows.push([
      kind,
      boundOf(party.start ?? entry.start),
      boundOf(party.end ?? entry.end),
      [...first, ...codes],
    ]);
  };
  for (const file of files) {
    for (const war of file.wars ?? []) {
      for (const party of war.parties) add('war', party, war);
    }
    for (const alliance of file.alliances ?? []) {
      for (const party of alliance.parties) add('alliance', party, alliance);
    }
    for (const rivalry of file.rivalries ?? []) add('rivalry', rivalry);
    for (const { faction, exceptions } of file.neutralFactions ?? []) {
      if (!isKnown(faction)) continue;
      rows.push(['neutral', 0, 0, [faction]]);
      for (const party of exceptions ?? []) {
        add('exception', party, {}, [faction]);
      }
    }
    for (const entry of file.containedFactions ?? []) {
      if (!isKnown(entry.host) || !isKnown(entry.contained)) continue;
      const row = [
        'contained',
        boundOf(entry.start),
        boundOf(entry.end),
        [entry.host, entry.contained],
        entry.fraction ?? 0,
      ] as const;
      rows.push(
        entry.opponents ? [...row, entry.opponents.filter(isKnown)] : row,
      );
    }
  }
  return rows;
}

function factionRow(faction: ISourceFaction): StarMapFactionRow {
  const { red = 128, green = 128, blue = 128 } = faction.color ?? {};
  const hex = [red, green, blue]
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('');
  const tags = faction.tags ?? [];
  const kind = tags.includes('CLAN')
    ? 'clan'
    : tags.includes('ABANDONED')
      ? 'nobody'
      : '';
  return [
    faction.key,
    faction.name,
    `#${hex}`,
    kind,
    byYear(faction.nameChanges),
    byYear({
      ...(faction.capital ? { 0: faction.capital } : {}),
      ...faction.capitalChanges,
    }).map(([year, capital]) => [year, systemId(capital)]),
  ];
}

export function buildStarMap(source: {
  readonly commit: string;
  readonly notice: readonly string[];
  readonly factions: readonly ISourceFaction[];
  readonly worlds: readonly ISourceSystem[];
  readonly jumpPoints: readonly ISourceSystem[];
  readonly diplomacy: readonly ISourceDiplomacy[];
}): IStarMapFile {
  const factionByCode = new Map(
    source.factions.map((faction) => [faction.key, faction]),
  );
  const factions = new Table<StarMapFactionRow>();
  const owners = new Table<readonly number[]>();
  const ratings = new Table<string>();

  const factionOf = (code: string): ISourceFaction => {
    // "PP.DRR" is a command of "PP".
    const known = FACTION_ALIASES[code] ?? code.split('.')[0];
    const faction = factionByCode.get(known);
    if (!faction) throw new Error(`Unknown faction ${code}`);
    return faction;
  };
  const factionIndex = (code: string): number =>
    factions.indexOf(factionRow(factionOf(code)));
  const tagsOf = (code: string): readonly string[] =>
    factionOf(code).tags ?? [];
  const ownerIndex = (codes: readonly string[]): number =>
    owners.indexOf([...new Set(codes.map(factionIndex))]);

  const primaryOf = (system: ISourceSystem): ISourcePlanet | undefined => {
    const slot = valueOf(system.primarySlot);
    return system.planet?.find(({ sysPos }) => valueOf(sysPos) === slot);
  };
  const planetName = (system: ISourceSystem): string =>
    valueOf(primaryOf(system)?.name) ?? system.id;
  const nameCount = new Map<string, number>();
  for (const system of source.worlds) {
    const name = planetName(system);
    nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
  }

  const worlds = source.worlds.map((system): StarMapWorldRow => {
    const kept = KEPT_NAMES[system.id];
    const own = planetName(system);
    const name = kept?.name ?? (nameCount.get(own) === 1 ? own : system.id);
    const primary = primaryOf(system);
    const events = primary ? sortedEvents(primary) : [];
    return [
      systemId(system.id),
      name,
      name === system.id ? 0 : system.id,
      system.xcood,
      system.ycood,
      valueOf(primary?.gravity) ?? 0,
      timeline(
        ownerChanges(system, (event) => {
          const value = valueOf(event.faction);
          return value === undefined || value === null
            ? undefined
            : typeof value === 'string'
              ? [value]
              : value;
        }).map(([day, codes]) => [day, ownerIndex(codes)]),
      ),
      timeline(
        events.flatMap((event) => {
          const text = valueOf(event.socioIndustrial);
          const rating = text ? ratingsOf(text) : undefined;
          return rating
            ? [[dayNumber(event.date), ratings.indexOf(rating)] as const]
            : [];
        }),
      ),
      timeline(populationChanges(populationOf(events))),
      starOf(system),
      stationChanges(system),
      ...planetColumns(primary),
    ];
  });
  worlds.push(
    ...RETIRED.map(
      ([id, name, x, y, owner]): StarMapWorldRow => [
        id,
        name,
        -1,
        x,
        y,
        0,
        [0, ownerIndex([owner])],
        [],
        [],
        // Nobody can jump there, so nobody recharges there.
        0,
        [],
      ],
    ),
  );

  const diplomacy = diplomacyRows(source.diplomacy, (code) =>
    factionByCode.has(code),
  );
  // Appended last: worlds point at the rows above by their place.
  for (const code of [
    ...LANDLESS_SIDES.filter((side) => factionByCode.has(side)),
    ...diplomacy.flatMap(([kind, , , codes]) =>
      kind === 'contained' ? codes : [],
    ),
  ]) {
    factionIndex(code);
  }

  const ids = new Set(worlds.map(([id]) => id));
  if (ids.size !== worlds.length) throw new Error('Two systems share an id');
  return {
    notice: source.notice,
    source: `https://github.com/MegaMek/mm-data/tree/${source.commit}/data/universe`,
    firstYear: FIRST_YEAR,
    factions: factions.entries,
    owners: owners.entries,
    ratings: ratings.entries,
    factionFacts: factions.entries.map(([code]) =>
      factsRow(factionByCode.get(code) as ISourceFaction),
    ),
    diplomacy,
    worlds,
    totals: source.worlds.flatMap((system) => {
      const main = primaryOf(system);
      const total = timeline(populationChanges(systemPopulation(system)));
      const own = timeline(
        populationChanges(main ? populationOf(sortedEvents(main)) : []),
      );
      return JSON.stringify(total) === JSON.stringify(own)
        ? []
        : [[systemId(system.id), total] as const];
    }),
    names: source.worlds.flatMap((system, at) => {
      const names = nameChanges(primaryOf(system), worlds[at][1]);
      return names.length ? [[systemId(system.id), names] as const] : [];
    }),
    jumpPoints: source.jumpPoints.map((point) => [
      point.id,
      point.xcood,
      point.ycood,
      starOf(point),
    ]),
    halls: source.worlds.flatMap((system) => {
      const levels = hallChanges(system, tagsOf);
      return levels.length ? [[systemId(system.id), levels] as const] : [];
    }),
    hpg: source.worlds.flatMap((system) => {
      const stations = stationsOf(system, primaryOf(system));
      return stations ? [stations] : [];
    }),
  };
}
