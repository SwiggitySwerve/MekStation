/**
 * MegaMek's technology facts of each catalog record: rules level, years and
 * availability. The one owner; partTechnology.json is generated from the
 * pinned source (see its header).
 */
import table from './partTechnology.json';

/** The table's columns; a year of 0 is none. */
export type PartTechnology = readonly [
  base: string,
  availability: string,
  level: number,
  prototype: number,
  production: number,
  common: number,
  clanPrototype: number,
  clanProduction: number,
  clanCommon: number,
  extinct: number,
  reintroduced: number,
  clanExtinct: number,
  clanReintroduced: number,
  /** Who had the prototype | production | reintroduction. */
  factions?: string,
];
type Table = Readonly<Record<string, PartTechnology>>;

const PARTS = table.parts as unknown as Table;
const AMMUNITION = table.ammunition as unknown as Table;

/** The row of a catalog id; undefined when the table has none. */
export const partTechnology = (id: string): PartTechnology | undefined =>
  PARTS[id];
/** Ammunition has its own ids: a bin can share one with a launcher. */
export const ammunitionTechnology = (id: string): PartTechnology | undefined =>
  AMMUNITION[id];
