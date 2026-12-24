/**
 * The layout of seed/star-map.json, written by scripts/star-map. A timeline
 * is a flat list of day (yyyymmdd, 0 for "when the map begins") and value.
 */

export type StarMapTimeline = readonly number[];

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
  readonly jumpPoints: readonly (readonly [id: string, x: number, y: number])[];
}
