/**
 * The layout of seed/star-map.json, written by scripts/star-map. A timeline
 * is a flat list of day (yyyymmdd, 0 for "when the map begins") and value.
 */
import type { PlanetPressure, PlanetTaint } from '@/types/starmap/StarSystem';

import { itemAt } from '@/utils/indexed';

export type StarMapTimeline = readonly number[];
/** A timeline of names: day, name, day, name. */
export type StarMapNameTimeline = readonly (number | string)[];

/** What `timeline` holds on `day`; undefined before its first entry. */
export function valueOn<T extends number | string = number>(
  timeline: readonly (number | T)[],
  day: number,
): T | undefined {
  let value: T | undefined;
  for (
    let i = 0;
    i < timeline.length && (itemAt(timeline, i) as number) <= day;
    i += 2
  ) {
    value = timeline[i + 1] as T | undefined;
  }
  return value;
}

/** `date` as the day a timeline is written in. */
export const dayOf = (date: Date): number =>
  date.getUTCFullYear() * 10_000 +
  (date.getUTCMonth() + 1) * 100 +
  date.getUTCDate();

/**
 * A star's class as one number: ten times the spectral class (O 0, B 1, A 2,
 * F 3, G 4, K 5, M 6) plus the subtype, so G2 is 42.
 */
export type StarMapStar = number;

export type StarMapFactionRow = readonly [
  code: string,
  name: string,
  color: string,
  /** 'nobody' stands for abandoned and undiscovered worlds. */
  kind: 'clan' | 'nobody' | '',
  nameChanges: readonly (readonly [year: number, name: string])[],
  /** System ids, the first from year 0. */
  capitals: readonly (readonly [year: number, id: string])[],
];

export type StarMapWorldRow = readonly [
  id: string,
  name: string,
  /** The name in the source, 0 when it is the same, -1 for a retired world. */
  sourceName: string | 0 | -1,
  x: number,
  /** Upwards on a printed map. */
  y: number,
  /** 0 when unknown. */
  gravity: number,
  owners: StarMapTimeline,
  ratings: StarMapTimeline,
  population: StarMapTimeline,
  star: StarMapStar,
  /** 1 while a recharge station stands at either jump point, else 0. */
  stations: StarMapTimeline,
  /**
   * The temperature, in °C, is there only when it is extreme
   * (extremeTemperature). Where the air is standard and breathable and no
   * temperature is extreme: 0 before a `body`, else left out. A pressure of
   * null: the source has neither pressure nor atmosphere.
   */
  air?:
    | 0
    | readonly [
        pressure: PlanetPressure | 'standard' | null,
        taint?: PlanetTaint | 0,
        temperature?: number,
      ],
  /** The main planet; left out where the system lists none. */
  body?: StarMapBody,
];

export type StarMapBody = readonly [
  /** In °C, null when nobody recorded it. */
  celsius: number | null,
  /** Percent of the surface under water. */
  water: number | null,
  /** A place in PLANET_LIFE. */
  life: number | null,
  /** A place in PLANET_KINDS. */
  kind: number,
  /** One bit for each of PLANET_PUBLISHABLE that a book publishes. */
  published: number,
];

/** What the rules of who fights whom read of a faction (universe/factions). */
export type StarMapFactionFacts = readonly [
  code: string,
  /** First and last year it exists, 0 where the source names none. */
  from: number,
  to: number,
  tags: readonly string[],
  /** Whether it hires mercenaries (1) or not (0) from a year on. */
  hires: readonly (readonly [year: number, hires: 0 | 1])[],
];

/**
 * One dated row of universe/factionDiplomacy. `from` and `to` are days, 0 for
 * no bound. In a war, alliance or rivalry every code stands against or beside
 * every other; a code listed twice does so against itself. An exception names
 * the neutral faction first; a contained row names the host and the guest.
 */
export type StarMapDiplomacyRow = readonly [
  kind: 'war' | 'alliance' | 'rivalry' | 'neutral' | 'exception' | 'contained',
  from: number,
  to: number,
  codes: readonly string[],
  /** Contained rows only: the guest's share of the host's space. */
  fraction?: number,
  /** Contained rows only: whom the guest may fight, when the source says. */
  opponents?: readonly string[],
];

export interface IStarMapFile {
  readonly notice: readonly string[];
  readonly source: string;
  readonly firstYear: number;
  readonly factions: readonly StarMapFactionRow[];
  /** Each entry lists faction indexes; a disputed system has several. */
  readonly owners: readonly (readonly number[])[];
  /**
   * Five letters: technology, industry, output, raw materials, farming. R
   * regressed, V advanced, else A to F.
   */
  readonly ratings: readonly string[];
  readonly factionFacts: readonly StarMapFactionFacts[];
  readonly diplomacy: readonly StarMapDiplomacyRow[];
  readonly worlds: readonly StarMapWorldRow[];
  readonly jumpPoints: readonly (readonly [
    id: string,
    x: number,
    y: number,
    star: StarMapStar,
  ])[];
  /**
   * The people of all planets of a system together, by day, where that differs
   * from the main planet's count in its row (PlanetarySystem.java:537-540).
   */
  readonly totals: readonly (readonly [id: string, people: StarMapTimeline])[];
  /** Systems whose name changes, their names from a day on. */
  readonly names: readonly (readonly [
    id: string,
    names: StarMapNameTimeline,
  ])[];
  /** Systems that ever have a hiring hall, its level (`HiringHallLevel`) by day. */
  readonly halls: readonly (readonly [id: string, levels: StarMapTimeline])[];
  /**
   * HPG stations by day. `planet` is the main planet's: twice the rank of its
   * class (a place in HPG_CLASSES), plus 1 where a book publishes the entry.
   * `system`, there only where another planet has a better station, is the
   * rank of the best one of all its planets. A system not listed, or a day
   * before the first entry, has none, unpublished.
   */
  readonly hpg: readonly (readonly [
    id: string,
    planet: StarMapTimeline,
    system?: StarMapTimeline,
  ])[];
}
