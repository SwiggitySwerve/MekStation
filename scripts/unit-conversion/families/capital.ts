/**
 * DropShips, JumpShips, WarShips and space stations, following the capital
 * loaders of MegaMek (BLKDropshipFile and the three Jumpship loaders).
 *
 * The three larger classes share six armor arcs and do not fly on thrust,
 * except the WarShip.
 */
import path from 'node:path';

import {
  CAPITAL_ARMOR_ARCS,
  CONTRACT_ARC_TO_BLK_LOCATION,
} from '@/services/units/unitLoaderService/capitalShipConstructionSource';
import armorArcs from '@/types/formats/blk-aerospace-armor.json';
import { BLK_UNIT_TYPE_MAP } from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  DEFAULT_JUMP_RANGE,
  hasSailByDefault,
  resolveCapitalDriveCoreType,
} from '@/utils/construction/aerospace/sourceFamily';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';

import type { Unit, Warn } from '../catalog';
import type { JsonObject } from '../json';
import type { BlkFile, BlkTags } from '../source';

import {
  componentTechBases,
  findTagName,
  getText,
  locationEquipment,
  parseArmorArray,
  parseFluff,
  parseMulId,
  parseNumber,
  quirkFields,
} from '../blk-fields';
import { blkFamily, pick } from '../catalog';
import { Float } from '../json';
import {
  SourceError,
  filledLines,
  parseIntText,
  repr,
  splitLines,
  truncate,
} from '../python-values';
import { blkArmorType, blkTechFields, eraOfYear, unitId } from '../tables';

const CLASSES: ReadonlySet<UnitType> = new Set([
  UnitType.DROPSHIP,
  UnitType.JUMPSHIP,
  UnitType.WARSHIP,
  UnitType.SPACE_STATION,
]);

/** The `UnitType` texts of the capital classes; three may also use the catalog spelling. */
const UNIT_TYPES: ReadonlyMap<string, UnitType> = new Map([
  ...Object.entries(BLK_UNIT_TYPE_MAP).filter(([, type]) => CLASSES.has(type)),
  ...[UnitType.DROPSHIP, UnitType.JUMPSHIP, UnitType.WARSHIP].map(
    (type) => [type, type] as const,
  ),
]);

/** [block name, location] pairs; their order is the order of the equipment list. */
function blocks(locations: readonly string[]): (readonly [string, string])[] {
  return locations.map((location) => [
    `${CONTRACT_ARC_TO_BLK_LOCATION[location]} Equipment`,
    location,
  ]);
}

const DROPSHIP_BLOCKS = blocks([
  'NOSE',
  'LEFT_SIDE',
  'RIGHT_SIDE',
  'AFT',
  'HULL',
]);

const BROADSIDES = ['LEFT_BROADSIDE', 'RIGHT_BROADSIDE'];
const FRONT_ALIASES: readonly (readonly [string, string])[] = [
  ['Front Right Side Equipment', 'FRONT_RIGHT_SIDE'],
  ['Front Left Side Equipment', 'FRONT_LEFT_SIDE'],
];
const BROADSIDE_ALIASES: readonly (readonly [string, string])[] = [
  ['Right Broadside Equipment', 'RIGHT_BROADSIDE'],
  ['Left Broadside Equipment', 'LEFT_BROADSIDE'],
];

const JUMPSHIP_BLOCKS = [
  ...blocks([...CAPITAL_ARMOR_ARCS, 'HULL']),
  ...FRONT_ALIASES,
];
const WARSHIP_BLOCKS = [
  ...blocks([...CAPITAL_ARMOR_ARCS, 'HULL', ...BROADSIDES]),
  ...FRONT_ALIASES,
  ...BROADSIDE_ALIASES,
];

// The large-craft codes (EquipmentType.java:104-105,125-126) and the capital
// ferro-carbide family. Code 0 is read as aerospace armor, code 41.
const ARMOR_CODES: ReadonlySet<number> = new Set([
  0, 11, 12, 13, 19, 20, 40, 41,
]);
const AEROSPACE_ARMOR = 41;

/** BLKFile `designtype` (Aero.java:437-438). */
const DESIGN_TYPES: ReadonlyMap<number, string> = new Map([
  [0, 'CIVILIAN'],
  [1, 'MILITARY'],
]);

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

/** Crew complement blocks (BLKDropshipFile.java:76-98) and their fields; absent is 0. */
const OPTIONAL_COUNTS: readonly (readonly [string, string])[] = [
  ['officers', 'officers'],
  ['gunners', 'gunners'],
  ['passengers', 'passengers'],
  ['battlearmor', 'battleArmor'],
  ['marines', 'marines'],
  ['otherpassenger', 'otherPassengers'],
];

/** Raises the error of one source, named by its file. */
type Reject = (message: string) => never;

/** A whole number, cut towards zero; an absent or unreadable value is an error. */
function requiredCount(tags: BlkTags, name: string, reject: Reject): number {
  const value = parseNumber(getText(tags, name));
  if (value === undefined) reject(`missing required <${name}> tag`);
  return truncate(value);
}

/** A count that is 0 when the block is absent or unreadable. */
function optionalCount(tags: BlkTags, name: string): number {
  return truncate(parseNumber(getText(tags, name)) ?? 0);
}

/** The effective armor code (BLKDropshipFile.java:165-173); only an absent code defaults. */
function armorCode(tags: BlkTags, reject: Reject): number {
  const text = getText(tags, 'armor_type');
  const code = text === undefined ? AEROSPACE_ARMOR : parseNumber(text);
  if (code === undefined || !ARMOR_CODES.has(code))
    reject(`unsupported capital armor_type ${repr(text)}`);
  return code || AEROSPACE_ARMOR;
}

/**
 * The tags as the loaders see them when they weigh the armor side: an absent or
 * standard code has already become aerospace armor (BLKFile.java:1950-1959).
 */
function armorSideTags(tags: BlkTags, code: number): BlkTags {
  if (code !== AEROSPACE_ARMOR) return tags;
  return new Map([
    ...tags,
    [findTagName(tags, 'armor_type') ?? 'armor_type', String(code)],
  ]);
}

/** `techBase`, `rulesLevel` and the facts that stand last in a unit. */
function techFields(tags: BlkTags, year: number, code: number) {
  const type = getText(tags, 'type', 'Type');
  const fields = blkTechFields(type, year);
  return {
    fields,
    trailing: {
      sourceTechType: fields.techBase === 'MIXED' ? type : undefined,
      ...componentTechBases(type, armorSideTags(tags, code)),
    },
  };
}

function gravDecks(tags: BlkTags, reject: Reject): number[] {
  // Legacy blocks give only a count; each gets a representative diameter.
  const legacy = [
    ['grav_deck', 50],
    ['grav_deck_large', 175],
    ['grav_deck_huge', 375],
  ] as const;
  const decks: number[] = legacy.flatMap(([name, diameter]) =>
    tags.has(name)
      ? Array<number>(Math.max(0, requiredCount(tags, name, reject))).fill(
          diameter,
        )
      : [],
  );
  for (const line of splitLines(getText(tags, 'grav_decks') ?? '')) {
    const diameter = parseIntText(line);
    if (diameter === undefined)
      throw new SourceError(
        `invalid literal for int() with base 10: ${repr(line)}`,
      );
    decks.push(diameter);
  }
  return decks;
}

/** Source facts and constructor defaults of the three Jumpship-derived loaders. */
function jumpShipFields(
  tags: BlkTags,
  unitType: UnitType,
  transporters: readonly string[],
  reject: Reject,
): JsonObject {
  const station = unitType === UnitType.SPACE_STATION;
  const warship = unitType === UnitType.WARSHIP;
  const family = station ? 'spaceStation' : warship ? 'warShip' : 'jumpShip';
  const decks = gravDecks(tags, reject);
  const legacyDocks = station ? 0 : optionalCount(tags, 'docking_collar');
  const collars = transporters.filter(
    (line) => line.split(':')[0]?.toLowerCase() === 'dockingcollar',
  );
  return {
    otherCrew: optionalCount(tags, 'other_crew'),
    driveCoreType:
      warship && tags.has('kf_core')
        ? requiredCount(tags, 'kf_core', reject)
        : resolveCapitalDriveCoreType(family, {}),
    jumpRange:
      warship && tags.has('jump_range')
        ? requiredCount(tags, 'jump_range', reject)
        : DEFAULT_JUMP_RANGE,
    hasSail: tags.has('sail')
      ? requiredCount(tags, 'sail', reject) !== 0
      : hasSailByDefault(family),
    hasLFBattery: !station && tags.has('lithium-fusion'),
    hasHPG: tags.has('hpg'),
    gravDecks: decks,
    dockingCollars: Math.max(0, legacyDocks) + collars.length,
    isModular: station ? tags.has('modular') : undefined,
  };
}

/** The blocks every capital class must have, checked in the order that decides the error. */
function readCounts(tags: BlkTags, unitType: UnitType, reject: Reject) {
  const dropship = unitType === UnitType.DROPSHIP;
  const names = dropship
    ? [...REQUIRED_COUNTS, 'SafeThrust']
    : [...REQUIRED_COUNTS, 'passengers'];
  if (unitType === UnitType.WARSHIP) names.push('SafeThrust');
  const counts = new Map(
    names.map((name) => [name, requiredCount(tags, name, reject)]),
  );
  const count = (name: string) => counts.get(name) ?? 0;
  // The JumpShip and station loaders force zero thrust, even when tagged.
  return { count, safeThrust: count('SafeThrust') };
}

function convert(
  { tags, path: sourcePath, file }: BlkFile,
  warn: Warn,
): Unit | undefined {
  const unitType = UNIT_TYPES.get(getText(tags, 'UnitType') ?? '');
  if (unitType === undefined) {
    if (getText(tags, 'UnitType') === undefined)
      warn(`Skipping ${path.basename(sourcePath)}: missing UnitType tag`);
    return undefined;
  }
  const reject: Reject = (message) => {
    throw new SourceError(`${path.basename(sourcePath)}: ${message}`);
  };
  const dropship = unitType === UnitType.DROPSHIP;
  const armorLocations = dropship ? armorArcs.largeCraft : CAPITAL_ARMOR_ARCS;

  const chassis =
    getText(tags, 'Name') ?? reject('missing required <Name> tag');
  const model = getText(tags, 'Model', 'model') ?? '';
  const yearValue = parseNumber(getText(tags, 'year', 'Year'));
  const tons = parseNumber(getText(tags, 'tonnage', 'Tonnage'));
  if (yearValue === undefined) reject('missing required <year> tag');
  if (tons === undefined) reject('missing required <tonnage> tag');
  const year = truncate(yearValue);
  const tonnage = tons === truncate(tons) ? truncate(tons) : new Float(tons);
  const { count, safeThrust } = readCounts(tags, unitType, reject);

  const armor = parseArmorArray(tags.get('armor'));
  if (armor.length !== armorLocations.length)
    reject(
      `expected ${armorLocations.length} armor values, found ${armor.length}`,
    );
  // A bad <type> is reported before a bad motion, design or armor code.
  blkTechFields(getText(tags, 'type', 'Type'), year);
  const motion = getText(tags, 'motion_type');
  if (dropship && motion === undefined)
    reject('missing required <motion_type> tag');
  const engine = tags.get('engine_type');
  if (engine !== undefined)
    warn(
      `${file}: ignored raw engine_type=${repr(engine)}; upstream capital ICE placeholder`,
    );
  const designValue = parseNumber(getText(tags, 'designtype'));
  const design =
    designValue === undefined
      ? Number(dropship || unitType === UnitType.WARSHIP)
      : truncate(designValue);
  const designType =
    DESIGN_TYPES.get(design) ?? reject(`unsupported designtype ${design}`);
  const code = armorCode(tags, reject);
  const tech = techFields(tags, year, code);

  const optional = OPTIONAL_COUNTS.filter(
    ([name]) => dropship || name !== 'otherpassenger',
  ).map(([name, field]) => [field, optionalCount(tags, name)] as const);
  const transporters = filledLines(getText(tags, 'transporters') ?? '');
  const built = parseNumber(getText(tags, 'originalBuildYear'));

  return {
    id: unitId(chassis, model),
    chassis,
    model,
    unitType,
    subType: unitType,
    ...tech.fields,
    era: eraOfYear(year),
    year,
    tonnage,
    // Only a DropShip states its motion; `spheroid` in any case is spheroid.
    motionType:
      dropship && motion?.toUpperCase() === 'SPHEROID'
        ? 'SPHEROID'
        : 'AERODYNE',
    designType,
    collarType: dropship ? optionalCount(tags, 'collartype') : undefined,
    movement: { safeThrust, maxThrust: calculateMaxThrust(safeThrust) },
    fuel: count('fuel'),
    structuralIntegrity: count('structural_integrity'),
    engine: { type: 'ICE' },
    heatSinks: {
      type: count('sink_type') === 1 ? 'DOUBLE' : 'SINGLE',
      count: count('heatsinks'),
    },
    armor: {
      type: blkArmorType(code),
      byArc: Object.fromEntries(
        armorLocations.map((location, index) => [location, armor[index]]),
      ),
    },
    equipment: locationEquipment(
      tags,
      dropship
        ? DROPSHIP_BLOCKS
        : unitType === UnitType.WARSHIP
          ? WARSHIP_BLOCKS
          : JUMPSHIP_BLOCKS,
    ),
    crew: count('crew'),
    escapePods: count('escape_pod'),
    lifeBoats: count('life_boat'),
    ...Object.fromEntries(optional),
    // Bay and quarters lines stay as written; the unit viewer reads them.
    transporters: transporters.length > 0 ? transporters : undefined,
    ...(dropship ? {} : jumpShipFields(tags, unitType, transporters, reject)),
    originalBuildYear: built === undefined ? undefined : truncate(built),
    mulId: parseMulId(tags),
    role: getText(tags, 'role'),
    source: getText(tags, 'source'),
    ...quirkFields(tags),
    fluff: parseFluff(tags),
    ...tech.trailing,
  };
}

const MANIFEST_FIELDS = [
  'id',
  'chassis',
  'model',
  'unitType',
  'subType',
  'techBase',
  'era',
  'year',
  'tonnage',
  'bv',
  'motionType',
  'role',
  'source',
  'mulId',
];

export const capital = {
  name: 'capital',
  strictName: 'capital',
  reportName: 'capital',
  folders: ['dropships', 'jumpships', 'warship', 'spacestation'],
  convert,
  manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
  parity: {
    field: 'tonnage',
    suffix: '_tons',
    lastDesign: true,
    // Each chassis has one tonnage across its variants.
    targets: [
      { chassis: 'Union', min: 3600, max: 3600 },
      { chassis: 'Leopard', min: 1900, max: 1900 },
      { chassis: 'Overlord', min: 9700, max: 9700 },
      { chassis: 'Behemoth', min: 100000, max: 100000 },
    ],
  },
};

export const capitalFamily = blkFamily(capital);
