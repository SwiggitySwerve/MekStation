/**
 * What a DropShip, JumpShip, WarShip or Space Station BLK file states, as the
 * capital loaders of MegaMek read it (BLKDropshipFile, BLKJumpshipFile,
 * BLKWarshipFile and BLKSpaceStationFile at 48fcb2f64). The catalog converter
 * (`scripts/unit-conversion/families/capital.ts`) and the BLK importer both
 * read these; each brings its own way of reading a block.
 */
import {
  CAPITAL_ARMOR_ARCS,
  CONTRACT_ARC_TO_BLK_LOCATION,
} from '@/services/units/unitLoaderService/capitalShipConstructionSource';
import armorArcs from '@/types/formats/blk-aerospace-armor.json';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  DEFAULT_JUMP_RANGE,
  hasSailByDefault,
  resolveCapitalDriveCoreType,
} from '@/utils/construction/aerospace/sourceFamily';

/** How a caller reads one file's blocks. */
export interface ICapitalBlocks {
  /** Whether the file has the block. */
  readonly has: (name: string) => boolean;
  /** The block's number cut towards zero; throws when it is absent or unreadable. */
  readonly required: (name: string) => number;
  /** The block's number cut towards zero, or 0 when it is absent or unreadable. */
  readonly optional: (name: string) => number;
}

/** A DropShip has four armor arcs, the three larger classes six. */
export function capitalArmorLocations(unitType: UnitType): readonly string[] {
  return unitType === UnitType.DROPSHIP
    ? armorArcs.largeCraft
    : CAPITAL_ARMOR_ARCS;
}

/** [block name, location] pairs; their order is the order of the equipment list. */
function blocks(locations: readonly string[]): (readonly [string, string])[] {
  return locations.map((location) => [
    `${CONTRACT_ARC_TO_BLK_LOCATION[location]} Equipment`,
    location,
  ]);
}

// Legacy names the loaders still read (BLKJumpshipFile.java:249-250,
// BLKWarshipFile.java:281-284).
const FRONT_ALIASES: readonly (readonly [string, string])[] = [
  ['Front Right Side Equipment', 'FRONT_RIGHT_SIDE'],
  ['Front Left Side Equipment', 'FRONT_LEFT_SIDE'],
];
const BROADSIDE_ALIASES: readonly (readonly [string, string])[] = [
  ['Right Broadside Equipment', 'RIGHT_BROADSIDE'],
  ['Left Broadside Equipment', 'LEFT_BROADSIDE'],
];

const DROPSHIP_BLOCKS = blocks([
  'NOSE',
  'LEFT_SIDE',
  'RIGHT_SIDE',
  'AFT',
  'HULL',
]);
const JUMPSHIP_BLOCKS = [
  ...blocks([...CAPITAL_ARMOR_ARCS, 'HULL']),
  ...FRONT_ALIASES,
];
const WARSHIP_BLOCKS = [
  ...blocks([
    ...CAPITAL_ARMOR_ARCS,
    'HULL',
    'LEFT_BROADSIDE',
    'RIGHT_BROADSIDE',
  ]),
  ...FRONT_ALIASES,
  ...BROADSIDE_ALIASES,
];

export function capitalEquipmentBlocks(
  unitType: UnitType,
): readonly (readonly [block: string, location: string])[] {
  if (unitType === UnitType.DROPSHIP) return DROPSHIP_BLOCKS;
  return unitType === UnitType.WARSHIP ? WARSHIP_BLOCKS : JUMPSHIP_BLOCKS;
}

// BLKDropshipFile.java:71-162 throws when one of these is absent.
const REQUIRED_COUNTS = [
  'crew',
  'life_boat',
  'escape_pod',
  'structural_integrity',
  'fuel',
  'heatsinks',
  'sink_type',
];

/**
 * The number blocks a file of the class must have, in the order that decides
 * the error. Only DropShips and WarShips have thrust: the JumpShip and station
 * loaders force zero thrust, even when the file states one
 * (BLKJumpshipFile.java:158; BLKSpaceStationFile.java:153).
 */
export function requiredCapitalBlocks(unitType: UnitType): string[] {
  if (unitType === UnitType.DROPSHIP) return [...REQUIRED_COUNTS, 'SafeThrust'];
  const names = [...REQUIRED_COUNTS, 'passengers'];
  return unitType === UnitType.WARSHIP ? [...names, 'SafeThrust'] : names;
}

/** Crew complement blocks (BLKDropshipFile.java:76-98) and their fields; absent is 0. */
const OPTIONAL_COUNTS: readonly (readonly [string, string])[] = [
  ['officers', 'officers'],
  ['gunners', 'gunners'],
  ['passengers', 'passengers'],
  ['battlearmor', 'battleArmor'],
  ['marines', 'marines'],
  ['otherpassenger', 'otherPassengers'],
];

/** [block name, field] pairs; only DropShips load other passengers. */
export function capitalCrewBlocks(
  unitType: UnitType,
): readonly (readonly [block: string, field: string])[] {
  return OPTIONAL_COUNTS.filter(
    ([name]) => unitType === UnitType.DROPSHIP || name !== 'otherpassenger',
  );
}

// The large-craft codes (EquipmentType.java:104-105,125-126) and the capital
// ferro-carbide family. Code 0 is read as aerospace armor, code 41.
const ARMOR_CODES: ReadonlySet<number> = new Set([
  0, 11, 12, 13, 19, 20, 40, 41,
]);

/** The armor code of a file without an `armor_type` block. */
export const CAPITAL_DEFAULT_ARMOR_CODE = 41;

/**
 * The armor code the loaders give a stated code (BLKDropshipFile.java:165-173),
 * or undefined for a code a capital ship cannot have.
 */
export function loadedCapitalArmorCode(stated: number): number | undefined {
  return ARMOR_CODES.has(stated)
    ? stated || CAPITAL_DEFAULT_ARMOR_CODE
    : undefined;
}

/** The `designtype` of a file without one (BLKDropshipFile.java:180-184; BLKJumpshipFile.java:217-221). */
export function defaultCapitalDesignCode(unitType: UnitType): number {
  return Number(
    unitType === UnitType.DROPSHIP || unitType === UnitType.WARSHIP,
  );
}

/** BLKFile `designtype` (Aero.java:437-438). */
export const CAPITAL_DESIGN_TYPES: ReadonlyMap<number, string> = new Map([
  [0, 'CIVILIAN'],
  [1, 'MILITARY'],
]);

/** Only a DropShip states its motion; `spheroid` in any case is spheroid. */
export function capitalMotionType(
  unitType: UnitType,
  stated: string | undefined,
): 'SPHEROID' | 'AERODYNE' {
  return unitType === UnitType.DROPSHIP && stated?.toUpperCase() === 'SPHEROID'
    ? 'SPHEROID'
    : 'AERODYNE';
}

// Legacy blocks give only a count; each gets a representative diameter.
const LEGACY_GRAV_DECKS = [
  ['grav_deck', 50],
  ['grav_deck_large', 175],
  ['grav_deck_huge', 375],
] as const;

/** The decks that a file states only as a count, by diameter. */
export function legacyGravDecks(
  source: Pick<ICapitalBlocks, 'has' | 'required'>,
): number[] {
  return LEGACY_GRAV_DECKS.flatMap(([name, diameter]) =>
    source.has(name)
      ? Array<number>(Math.max(0, source.required(name))).fill(diameter)
      : [],
  );
}

/** K-F, deck and collar fields of a JumpShip, WarShip or Space Station. */
export interface ICapitalJumpFields {
  readonly otherCrew: number;
  readonly driveCoreType: number;
  readonly jumpRange: number;
  readonly hasSail: boolean;
  readonly hasLFBattery: boolean;
  readonly hasHPG: boolean;
  readonly gravDecks: number[];
  readonly dockingCollars: number;
  /** Stations only; undefined for the other classes. */
  readonly isModular: boolean | undefined;
}

/**
 * Source facts and constructor defaults of the three Jumpship-derived loaders.
 * `statedGravDecks` reads the diameters of the `grav_decks` block.
 */
export function capitalJumpFields(
  source: ICapitalBlocks,
  unitType: UnitType,
  statedGravDecks: () => readonly number[],
  transporters: readonly string[],
): ICapitalJumpFields {
  const station = unitType === UnitType.SPACE_STATION;
  const warship = unitType === UnitType.WARSHIP;
  const family = station ? 'spaceStation' : warship ? 'warShip' : 'jumpShip';
  const gravDecks = [...legacyGravDecks(source), ...statedGravDecks()];
  const legacyDocks = station ? 0 : source.optional('docking_collar');
  const collars = transporters.filter(
    (line) => line.split(':')[0]?.toLowerCase() === 'dockingcollar',
  );
  return {
    otherCrew: source.optional('other_crew'),
    driveCoreType:
      warship && source.has('kf_core')
        ? source.required('kf_core')
        : resolveCapitalDriveCoreType(family, {}),
    jumpRange:
      warship && source.has('jump_range')
        ? source.required('jump_range')
        : DEFAULT_JUMP_RANGE,
    hasSail: source.has('sail')
      ? source.required('sail') !== 0
      : hasSailByDefault(family),
    hasLFBattery: !station && source.has('lithium-fusion'),
    hasHPG: source.has('hpg'),
    gravDecks,
    dockingCollars: Math.max(0, legacyDocks) + collars.length,
    isModular: station ? source.has('modular') : undefined,
  };
}
