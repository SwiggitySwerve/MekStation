/**
 * The layout of seed/star-map.json, written by scripts/star-map. A timeline
 * is a flat list of day (yyyymmdd, 0 for "when the map begins") and value.
 */
import { itemAt } from '@/utils/indexed';

export type StarMapTimeline = readonly number[];

/** What `timeline` holds on `day`; undefined before its first entry. */
export function valueOn(
  timeline: StarMapTimeline,
  day: number,
): number | undefined {
  let value: number | undefined;
  for (let i = 0; i < timeline.length && itemAt(timeline, i) <= day; i += 2) {
    value = timeline[i + 1];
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
];

export interface IStarMapFile {
  readonly notice: readonly string[];
  readonly source: string;
  readonly firstYear: number;
  readonly factions: readonly StarMapFactionRow[];
  /** Each entry lists faction indexes; a disputed system has several. */
  readonly owners: readonly (readonly number[])[];
  /** Technology, industry and output: R regressed, V advanced, else A to F. */
  readonly ratings: readonly string[];
  readonly worlds: readonly StarMapWorldRow[];
  readonly jumpPoints: readonly (readonly [
    id: string,
    x: number,
    y: number,
    star: StarMapStar,
  ])[];
  /** Systems that ever have a hiring hall, its level (`HiringHallLevel`) by day. */
  readonly halls: readonly (readonly [id: string, levels: StarMapTimeline])[];
}
