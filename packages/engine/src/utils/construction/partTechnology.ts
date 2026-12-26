/**
 * The technology facts of each catalog record, and of the engines, gyros,
 * cockpits, armor, structure and other systems the catalog has none for: rules
 * level, years and availability. The one owner; partTechnology.json is
 * generated from the pinned MegaMek and MekHQ sources (see its header).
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
const SYSTEMS = table.systems as unknown as Table;

/** The row of a catalog id; undefined when the table has none. */
export const partTechnology = (id: string): PartTechnology | undefined =>
  PARTS[id];
/** Ammunition has its own ids: a bin can share one with a launcher. */
export const ammunitionTechnology = (id: string): PartTechnology | undefined =>
  AMMUNITION[id];

export type TechnologySystem =
  | 'engine'
  | 'gyro'
  | 'cockpit'
  | 'armor'
  | 'structure';

/**
 * The row of an engine, gyro, cockpit, armor or structure by our name for its
 * type. An engine rated above 400 has facts of its own where MegaMek gives any
 * (Engine.java:260, 1016-1100).
 */
export const systemTechnology = (
  system: TechnologySystem,
  type: string,
  engineRating = 0,
): PartTechnology | undefined =>
  (engineRating > 400 ? SYSTEMS[`${system}/${type}/large`] : undefined) ??
  SYSTEMS[`${system}/${type}`];

/** Systems that come in one kind, which only MekHQ knows as parts. */
export type NamedTechnology =
  | 'Sensors'
  | 'Life Support'
  | 'Actuator'
  | 'Superheavy Actuator'
  | 'Vehicle Location'
  | 'Rotor';

export const namedTechnology = (
  name: NamedTechnology,
): PartTechnology | undefined => SYSTEMS[name];
