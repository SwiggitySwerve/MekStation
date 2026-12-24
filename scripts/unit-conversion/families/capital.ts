/**
 * DropShips, JumpShips, WarShips and space stations, following the capital
 * loaders of MegaMek (BLKDropshipFile and the three Jumpship loaders).
 *
 * The three larger classes share six armor arcs and do not fly on thrust,
 * except the WarShip.
 */
import path from 'node:path';

import {
  CAPITAL_DEFAULT_ARMOR_CODE,
  CAPITAL_DESIGN_TYPES,
  capitalArmorLocations,
  capitalCrewBlocks,
  capitalEquipmentBlocks,
  capitalJumpFields,
  capitalMotionType,
  defaultCapitalDesignCode,
  loadedCapitalArmorCode,
  requiredCapitalBlocks,
  type ICapitalBlocks,
} from '@/services/units/capitalSourceRules';
import { BLK_UNIT_TYPE_MAP } from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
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
  const stated =
    text === undefined ? CAPITAL_DEFAULT_ARMOR_CODE : parseNumber(text);
  return (
    (stated === undefined ? undefined : loadedCapitalArmorCode(stated)) ??
    reject(`unsupported capital armor_type ${repr(text)}`)
  );
}

/**
 * The tags as the loaders see them when they weigh the armor side: an absent or
 * standard code has already become aerospace armor (BLKFile.java:1950-1959).
 */
function armorSideTags(tags: BlkTags, code: number): BlkTags {
  if (code !== CAPITAL_DEFAULT_ARMOR_CODE) return tags;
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

/** The blocks of a file as the capital rules ask for them. */
function capitalBlocks(tags: BlkTags, reject: Reject): ICapitalBlocks {
  return {
    has: (name) => tags.has(name),
    required: (name) => requiredCount(tags, name, reject),
    optional: (name) => optionalCount(tags, name),
  };
}

/** The diameters of the `grav_decks` block, one a line. */
function statedGravDecks(tags: BlkTags): number[] {
  return splitLines(getText(tags, 'grav_decks') ?? '').map((line) => {
    const diameter = parseIntText(line);
    if (diameter === undefined)
      throw new SourceError(
        `invalid literal for int() with base 10: ${repr(line)}`,
      );
    return diameter;
  });
}

/** The blocks every capital class must have, checked in the order that decides the error. */
function readCounts(tags: BlkTags, unitType: UnitType, reject: Reject) {
  const counts = new Map(
    requiredCapitalBlocks(unitType).map((name) => [
      name,
      requiredCount(tags, name, reject),
    ]),
  );
  const count = (name: string) => counts.get(name) ?? 0;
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
  const armorLocations = capitalArmorLocations(unitType);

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
      ? defaultCapitalDesignCode(unitType)
      : truncate(designValue);
  const designType =
    CAPITAL_DESIGN_TYPES.get(design) ??
    reject(`unsupported designtype ${design}`);
  const code = armorCode(tags, reject);
  const tech = techFields(tags, year, code);

  const optional = capitalCrewBlocks(unitType).map(
    ([name, field]) => [field, optionalCount(tags, name)] as const,
  );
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
    motionType: capitalMotionType(unitType, motion),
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
    equipment: locationEquipment(tags, capitalEquipmentBlocks(unitType)),
    crew: count('crew'),
    escapePods: count('escape_pod'),
    lifeBoats: count('life_boat'),
    ...Object.fromEntries(optional),
    // Bay and quarters lines stay as written; the unit viewer reads them.
    transporters: transporters.length > 0 ? transporters : undefined,
    ...(dropship
      ? {}
      : capitalJumpFields(
          capitalBlocks(tags, reject),
          unitType,
          () => statedGravDecks(tags),
          transporters,
        )),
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
