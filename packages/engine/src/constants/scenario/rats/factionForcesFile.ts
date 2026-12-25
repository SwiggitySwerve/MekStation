/**
 * The layout of the files seed/faction-forces*.json and seed/troop-space.json,
 * written by scripts/faction-forces.
 * A weight is a share of a faction's table in a data year, in percent, stored
 * as one letter on a scale of steps of 1.2, so it is at most 10% off.
 */

export type FactionForcesDesignRow = readonly [
  unitId: string,
  chassis: string,
  model: string,
  tonnage: number,
  bv: number,
  introductionYear: number,
  /** 1 for a design that dies without air (`airDoom`), else left out. */
  needsAir?: 1,
];

/**
 * A design's weights: its index in `designs`, the index in `years` of the
 * first letter, and one letter for each year from there on.
 */
export type FactionForcesRow = readonly [
  design: number,
  firstYear: number,
  weights: string,
];

/** By faction code. A code instead of rows names one with the same table. */
export type IFactionForcesTables = Readonly<
  Record<string, string | readonly FactionForcesRow[]>
>;

interface IForcesHead {
  readonly notice: readonly string[];
  readonly source: Readonly<Record<string, string>>;
  readonly years: readonly number[];
  readonly designs: readonly FactionForcesDesignRow[];
}

export interface IFactionForcesFile extends IForcesHead {
  readonly factions: IFactionForcesTables;
}

/**
 * What a better or worse equipped force fields: tables for each equipment
 * rating, 0 (F) to 4 (A). A faction whose table is the ordinary one is left out.
 */
export interface IRatedForcesFile extends IForcesHead {
  readonly ratings: readonly IFactionForcesTables[];
}

/**
 * The vehicles, the infantry, the battle armor or the aircraft: the ordinary
 * tables, and what differs for each rating.
 */
export type IWholeForcesFile = IFactionForcesFile & IRatedForcesFile;

/** The tons of each troop space of a vehicle, for the vehicles with one. */
export interface ITroopSpaceFile {
  readonly vehicles: Readonly<Record<string, readonly number[]>>;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** In a year without the design. */
const NONE = '.';
/** The share the first letter stands for, in percent. */
const LOWEST = 0.01;
const STEP = 1.2;

export function encodeShare(percent: number): string {
  if (percent <= 0) return NONE;
  const index = Math.round(Math.log(percent / LOWEST) / Math.log(STEP));
  return index < 0 ? NONE : LETTERS.charAt(Math.min(index, LETTERS.length - 1));
}

export function decodeShare(letter: string): number {
  const index = letter === '' ? -1 : LETTERS.indexOf(letter);
  return index < 0 ? 0 : LOWEST * Math.pow(STEP, index);
}
