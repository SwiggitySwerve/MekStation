/**
 * Combat and support vehicles. Fixed-wing support vehicles are in the same
 * mekfiles folder but belong to the aerospace family.
 */
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  computeEngineRating,
  computeFlankMP,
  computeStoredVehicleEngineRating,
  hasSupportVehicleSizeTable,
} from '@/utils/construction/vehicle/engine';
import supportEngine from '@/utils/construction/vehicle/supportEngine.json';
import {
  getVehicleWeightClass,
  toVehicleCatalogWeightClassToken,
} from '@/utils/construction/vehicle/weightClass';

import type { Unit, Warn } from '../catalog';
import type { JsonObject } from '../json';
import type { BlkFile, BlkTags } from '../source';

import {
  barArmorFields,
  componentTechBases,
  getText,
  locationEquipment,
  parseArmorArray,
  parseFluff,
  parseMulId,
  parseNumber,
  parseSystemManufacturers,
  quirkFields,
} from '../blk-fields';
import { blkFamily, pick } from '../catalog';
import { Float } from '../json';
import { SourceError, repr, truncate } from '../python-values';
import {
  blkArmorType,
  blkEngineType,
  blkTechFields,
  eraOfYear,
  unitId,
} from '../tables';
import { patchworkArmorFields, vehicleArmor } from './vehicle-armor';
import { vehicleQualifiers } from './vehicle-qualifiers';

const VEHICLE_UNIT_TYPES: ReadonlySet<string> = new Set([
  'Tank',
  'VTOL',
  'SupportTank',
  'LargeSupportTank',
  'SupportVTOL',
  'Naval',
  'Hover',
  'Wheeled',
  'Tracked',
  'Hydrofoil',
  'Submarine',
  'WiGE',
]);

const UNSUPPORTED_UNIT_TYPES: ReadonlySet<string> = new Set([
  'Warship',
  'WarShip',
  'Dropship',
  'DropShip',
  'JumpShip',
  'Jumpship',
  'SpaceStation',
  'LAM',
  'QuadVee',
  'MobileStructure',
]);

const SUPPORT_UNIT_TYPES: ReadonlySet<string> = new Set([
  'SupportTank',
  'LargeSupportTank',
  'SupportVTOL',
]);

/** Spellings that are not the catalog's; every other text is kept as it stands. */
const MOTION_ALIASES: ReadonlyMap<string, string> = new Map([
  ['Leg', 'Tracked'],
  ['Jump', 'VTOL'],
]);

const EQUIPMENT_BLOCKS: readonly (readonly [string, string])[] = [
  ['Front Equipment', 'FRONT'],
  ['Right Equipment', 'RIGHT'],
  ['Left Equipment', 'LEFT'],
  ['Rear Equipment', 'REAR'],
  ['Turret Equipment', 'TURRET'],
  ['Body Equipment', 'BODY'],
  ['Secondary Turret Equipment', 'TURRET_2'],
  ['Front Turret Equipment', 'TURRET_2'],
  ['Rear Turret Equipment', 'TURRET'],
  ['Front Right Equipment', 'FRONT_RIGHT'],
  ['Front Left Equipment', 'FRONT_LEFT'],
  ['Rear Right Equipment', 'REAR_RIGHT'],
  ['Rear Left Equipment', 'REAR_LEFT'],
  ['Rotor Equipment', 'ROTOR'],
  ['Sponson Turret Equipment', 'SPONSON'],
];

/** A whole number from a block that may be absent; absent or unreadable is 0. */
function countOrZero(tags: BlkTags, ...names: readonly string[]): number {
  return truncate(parseNumber(getText(tags, ...names)) ?? 0);
}

function outputUnitType(source: string, motionType: string): string {
  if (SUPPORT_UNIT_TYPES.has(source)) return UnitType.SUPPORT_VEHICLE;
  return source === 'VTOL' || motionType === 'VTOL'
    ? UnitType.VTOL
    : UnitType.VEHICLE;
}

/**
 * The effective rating of the owning unit, not the stored sentinel 0. A support
 * rating of a fractional tonnage is a float, unless the cap replaces it.
 */
function engineRating(
  support: boolean,
  tonnage: number,
  cruiseMP: number,
  motionType: string,
  engineLess: boolean,
): number | Float {
  // A motion type outside the enum has no suspension rule, so its factor is 0.
  const motion = motionType as GroundMotionType;
  if (!support)
    return computeEngineRating(tonnage, cruiseMP, motion, engineLess);
  const rating = computeStoredVehicleEngineRating(
    tonnage,
    cruiseMP,
    motion,
    true,
  );
  return !Number.isInteger(tonnage) &&
    tonnage * cruiseMP < supportEngine.maxRating
    ? new Float(rating)
    : rating;
}

/**
 * EntityWeightClass.getWeightClass: support size by movement mode, else the tank
 * bands, by unit type and tonnage only. An unknown support mode is an error.
 */
function weightClass(
  support: boolean,
  tonnage: number,
  motionType: string,
): string {
  if (support && !hasSupportVehicleSizeTable(motionType))
    throw new SourceError(
      `support vehicle motion_type ${repr(motionType)} has no pinned size table`,
    );
  return toVehicleCatalogWeightClassToken(
    getVehicleWeightClass(
      tonnage,
      support ? UnitType.SUPPORT_VEHICLE : UnitType.VEHICLE,
      motionType,
    ),
  );
}

function readArmor(
  { tags, file }: BlkFile,
  unitType: string,
  motion: string | undefined,
  tonnage: number,
): JsonObject {
  const support = SUPPORT_UNIT_TYPES.has(unitType);
  const values = parseArmorArray(tags.get('armor') || tags.get('Armor'));
  const code = tags.get('armor_type');
  const type = blkArmorType(code === undefined ? undefined : String(code));
  // Only the support loaders read the BAR rating (loadSVArmor).
  const bar = barArmorFields(tags, parseNumber(code), support);
  const byLocation = vehicleArmor(file, unitType, motion, tonnage, values);
  const patchwork =
    parseNumber(code) === 7
      ? patchworkArmorFields(tags, Object.keys(byLocation), support)
      : {};
  return {
    type: bar.type ?? type,
    barRating: bar.barRating,
    barMaterialRating: bar.barMaterialRating,
    ...patchwork,
    byLocation,
  };
}

function readFluff(tags: BlkTags): JsonObject | undefined {
  const texts = parseFluff(tags);
  const systemManufacturer = parseSystemManufacturers(tags);
  return texts || systemManufacturer
    ? { ...texts, systemManufacturer }
    : undefined;
}

function convert(source: BlkFile, _warn: Warn): Unit | undefined {
  const { tags } = source;
  const sourceType = getText(tags, 'UnitType');
  if (sourceType === undefined || !VEHICLE_UNIT_TYPES.has(sourceType))
    return undefined;

  const chassis = getText(tags, 'Name');
  const year = parseNumber(getText(tags, 'year', 'Year'));
  if (!chassis || year === undefined) return undefined;
  const wholeYear = truncate(year);
  const tonnage = parseNumber(getText(tags, 'tonnage', 'Tonnage'));
  if (tonnage === undefined) return undefined;
  // Rejects NaN and infinity, as `int(tonnage)` does.
  truncate(tonnage);
  const model = getText(tags, 'Model', 'model') ?? '';

  const declared = tags.get('type') ?? tags.get('Type') ?? 'IS Level 1';
  const techType = String(declared);
  const tech = blkTechFields(techType, wholeYear);

  // A VTOL file may leave its motion type to the unit type.
  const motion =
    getText(tags, 'motion_type') ??
    (sourceType === 'VTOL' ? 'VTOL' : undefined);
  const motionType =
    motion === undefined ? 'Tracked' : (MOTION_ALIASES.get(motion) ?? motion);
  const support = SUPPORT_UNIT_TYPES.has(sourceType);

  const cruiseMP = countOrZero(tags, 'cruiseMP', 'CruiseMP');
  const jumpMP = countOrZero(tags, 'jumpingMP', 'JumpMP');

  const engineCode = tags.get('engine_type');
  const engineType = blkEngineType(
    engineCode === undefined ? undefined : String(engineCode),
  );
  const engine = {
    type: engineType,
    rating: engineRating(
      support,
      tonnage,
      cruiseMP,
      motionType,
      engineType === 'NONE',
    ),
  };

  const armor = readArmor(source, sourceType, motion, tonnage);
  const equipment = locationEquipment(tags, EQUIPMENT_BLOCKS);
  const mulId = parseMulId(tags);

  return {
    id: unitId(chassis, model),
    chassis,
    model,
    unitType: outputUnitType(sourceType, motionType),
    ...tech,
    era: eraOfYear(wholeYear),
    year: wholeYear,
    tonnage: Number.isInteger(tonnage) ? tonnage : new Float(tonnage),
    weightClass: weightClass(support, tonnage, motionType),
    motionType,
    movement: { cruiseMP, flankMP: computeFlankMP(cruiseMP), jumpMP },
    engine,
    armor,
    equipment,
    ...vehicleQualifiers(tags),
    mulId,
    role: getText(tags, 'role'),
    source: getText(tags, 'source'),
    ...quirkFields(tags),
    fluff: readFluff(tags),
    ...componentTechBases(techType, tags),
  };
}

const MANIFEST_FIELDS = [
  'id',
  'chassis',
  'model',
  'unitType',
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

export const vehicle = {
  name: 'vehicles',
  strictName: 'vehicles',
  reportName: 'vehicle',
  folders: ['vehicles'],
  unsupportedUnitTypes: UNSUPPORTED_UNIT_TYPES,
  convert,
  manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
  // Also no `\ * ? " < > |`, which Windows refuses in a file name.
  fileName: (name: string) => name.replace(/[\\/:*?"<>|]/g, '-'),
  parity: {
    field: 'tonnage',
    suffix: '_tons',
    lastDesign: true,
    targets: [
      { chassis: 'Manticore Heavy Tank', min: 55, max: 65 },
      { chassis: 'Puma Assault Tank', min: 90, max: 100 },
      { chassis: 'Savannah Master Hovercraft', min: 4, max: 6 },
      { chassis: 'Scorpion Light Tank', min: 20, max: 30 },
      { chassis: 'Demolisher Heavy Tank', min: 75, max: 85 },
      { chassis: 'LRM Carrier', min: 55, max: 65 },
      { chassis: 'SRM Carrier', min: 55, max: 65 },
      { chassis: 'Hetzer Wheeled Assault Gun', min: 35, max: 45 },
      { chassis: 'Pegasus Scout Hover Tank', min: 30, max: 40 },
      { chassis: 'Galleon Light Tank', min: 25, max: 35 },
    ],
  },
};

export const vehicleFamily = blkFamily(vehicle);
