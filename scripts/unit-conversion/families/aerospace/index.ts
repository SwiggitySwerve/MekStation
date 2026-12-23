/**
 * Aerospace fighters, conventional fighters, fixed-wing support units and Small
 * Craft. The catalog also scans `vehicles` for fixed-wing support units.
 */
import path from 'node:path';

import cockpitCodes from '@/types/formats/blk-aerospace-cockpit.json';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import {
  getAerospaceWeightClass,
  toAerospaceCatalogWeightClassToken,
} from '@/utils/construction/aerospace/weightClass';

import type { Unit, Warn } from '../../catalog';
import type { JsonObject } from '../../json';
import type { BlkFile, BlkTags } from '../../source';

import {
  componentTechBases,
  getText,
  locationEquipment,
  parseFluff,
  parseMulId,
  parseNumber,
  quirkFields,
} from '../../blk-fields';
import { blkFamily, pick } from '../../catalog';
import { Float } from '../../json';
import {
  SourceError,
  parseFloatText,
  repr,
  roundHalfEven,
  truncate,
} from '../../python-values';
import { blkEngineType, blkTechFields, eraOfYear, unitId } from '../../tables';
import {
  FIGHTER_ARCS,
  SMALL_CRAFT_ARCS,
  aerospaceArmor,
  armorByArc,
} from './armor';
import { paidArmorTonnage } from './paid-armor';
import { aerospaceQualifiers } from './qualifiers';

type SubType =
  | 'AerospaceFighter'
  | 'ConventionalFighter'
  | 'FixedWingSupport'
  | 'SmallCraft';

const SUB_TYPES: ReadonlyMap<string, readonly [SubType, unitType: string]> =
  new Map([
    ['Aero', ['AerospaceFighter', 'Aerospace']],
    ['AeroSpaceFighter', ['AerospaceFighter', 'Aerospace']],
    ['ConvFighter', ['ConventionalFighter', 'Conventional Fighter']],
    ['FixedWingSupport', ['FixedWingSupport', 'Conventional Fighter']],
    ['SmallCraft', ['SmallCraft', 'Small Craft']],
  ]);

const UNSUPPORTED_UNIT_TYPES: ReadonlySet<string> = new Set([
  'Dropship',
  'DropShip',
  'Jumpship',
  'JumpShip',
  'Warship',
  'WarShip',
  'SpaceStation',
  'Tank',
  'VTOL',
  'BattleArmor',
  'Infantry',
  'ProtoMech',
]);

const FIGHTER_EQUIPMENT: readonly (readonly [string, string])[] = [
  ['Nose Equipment', 'NOSE'],
  ['Left Wing Equipment', 'LEFT_WING'],
  ['Right Wing Equipment', 'RIGHT_WING'],
  ['Aft Equipment', 'AFT'],
  ['Wings Equipment', 'WINGS'],
  ['Fuselage Equipment', 'FUSELAGE'],
  ['Body Equipment', 'FUSELAGE'],
  ['Front Equipment', 'NOSE'],
  ['Left Equipment', 'LEFT_WING'],
  ['Right Equipment', 'RIGHT_WING'],
  ['Rear Equipment', 'AFT'],
];

const SMALL_CRAFT_EQUIPMENT: readonly (readonly [string, string])[] = [
  ['Nose Equipment', 'NOSE'],
  ['Left Side Equipment', 'LEFT_SIDE'],
  ['Right Side Equipment', 'RIGHT_SIDE'],
  ['Left Wing Equipment', 'LEFT_SIDE'],
  ['Right Wing Equipment', 'RIGHT_SIDE'],
  ['Aft Equipment', 'AFT'],
  ['Fuselage Equipment', 'FUSELAGE'],
  ['Body Equipment', 'FUSELAGE'],
  ['Hull Equipment', 'HULL'],
];

// Codes 4 to 6 are not native cockpit codes; the converter has always read them.
const COCKPITS: ReadonlyMap<number, string> = new Map([
  ...Object.entries(cockpitCodes).map(
    ([code, name]) => [Number(code), name] as const,
  ),
  [4, 'STANDARD_AERO'],
  [5, 'PRIMITIVE_AERO'],
  [6, 'CLAN'],
]);

/** An unknown or unreadable cockpit code is the standard cockpit. */
export function cockpitType(code: string | undefined): string {
  const number = code === undefined ? undefined : parseFloatText(code);
  if (number === undefined || Number.isNaN(number)) return 'STANDARD';
  return COCKPITS.get(truncate(number)) ?? 'STANDARD';
}

/** A count that is zero when the block is absent or not a number. */
function count(tags: BlkTags, ...names: readonly string[]): number {
  return truncate(parseNumber(getText(tags, ...names)) ?? 0);
}

function requireBlock(
  { tags, path: source }: BlkFile,
  label: string,
  names: readonly string[],
): void {
  if (!names.some((name) => tags.has(name)))
    throw new SourceError(
      `${path.posix.basename(source)}: missing required <${label}> tag`,
    );
}

/** Thrust, fuel, structure and heat sinks, checked in the order that decides which error is reported. */
function readSystems(source: BlkFile, subType: SubType, tonnage: number) {
  const { tags } = source;
  const fighter =
    subType === 'AerospaceFighter' || subType === 'ConventionalFighter';
  const safeThrust = count(tags, 'SafeThrust', 'safeThrust');
  const fuel = count(tags, 'fuel', 'Fuel');
  // Aero.java:804-808 derives the structure of a fighter; FixedWingSupport.java:135-138
  // uses thrust alone; BLKSmallCraftFile.java:125-128 reads it.
  let integrity = safeThrust;
  if (fighter) integrity = Math.max(Math.floor(tonnage / 10), safeThrust);
  else if (subType === 'SmallCraft')
    integrity = count(tags, 'SI', 'si', 'structural_integrity');
  // BLKAeroSpaceFighterFile.java:91-102 requires both heat sink blocks.
  if (fighter) requireBlock(source, 'heatsinks', ['heatsinks', 'Heatsinks']);
  const heatSinks = count(tags, 'heatsinks', 'Heatsinks');
  if (fighter) requireBlock(source, 'sink_type', ['sink_type', 'heat_sinks']);
  const sinkType = count(tags, 'sink_type', 'heat_sinks');
  return {
    movement: { safeThrust, maxThrust: calculateMaxThrust(safeThrust) },
    fuel,
    structuralIntegrity: integrity,
    heatSinks: {
      type: sinkType === 1 ? 'DOUBLE' : 'SINGLE',
      count: heatSinks,
    },
  };
}

/** The sum of the `cargobay:<tons>` transporters; a size that is no number is left out. */
function cargoCapacity(transporters: JsonObject['transporters']): number {
  let total = 0;
  for (const line of Array.isArray(transporters) ? transporters : []) {
    if (!String(line).startsWith('cargobay:')) continue;
    total += parseFloatText(String(line).split(':')[1] ?? '') ?? 0;
  }
  return total;
}

function smallCraftFields(
  tags: BlkTags,
  transporters: JsonObject['transporters'],
) {
  const crew = count(tags, 'crew');
  const passengers = count(tags, 'passengers');
  const escapePods = count(tags, 'escapepods', 'escape_pods');
  const lifeBoats = count(tags, 'lifeboats', 'life_boats');
  return {
    crew,
    passengers,
    cargoCapacity: new Float(roundHalfEven(cargoCapacity(transporters), 2)),
    escapePods,
    lifeBoats,
  };
}

/** A file that lacks an identifying fact gives no unit and a warning. */
function convert(source: BlkFile, warn: Warn): Unit | undefined {
  const { tags, file } = source;
  const unitTypeRaw = getText(tags, 'UnitType');
  const skip = (what: string) => {
    warn(`Skipping ${path.basename(file)}: missing ${what} tag`);
    return undefined;
  };
  if (unitTypeRaw === undefined) return skip('UnitType');
  const kind = SUB_TYPES.get(unitTypeRaw);
  if (!kind) return undefined;
  const [subType, unitType] = kind;

  const chassis = getText(tags, 'Name');
  if (chassis === undefined) return skip('Name');
  const model = getText(tags, 'Model', 'model') ?? '';
  const yearValue = parseNumber(getText(tags, 'year', 'Year'));
  if (yearValue === undefined) return skip('year');
  const year = truncate(yearValue);
  const tonnage = parseNumber(getText(tags, 'tonnage', 'Tonnage'));
  if (tonnage === undefined) return skip('tonnage');
  const whole = truncate(tonnage);

  const techType = String(tags.get('type') ?? tags.get('Type') ?? 'IS Level 2');
  const technology = blkTechFields(techType, year);
  const motionType =
    getText(tags, 'motion_type')?.toLowerCase() === 'spheroid'
      ? 'SPHEROID'
      : 'AERODYNE';
  const { movement, fuel, structuralIntegrity, heatSinks } = readSystems(
    source,
    subType,
    tonnage,
  );

  const smallCraft = subType === 'SmallCraft';
  const engineCode = tags.get('engine_type') as string | undefined;
  // BLKSmallCraftFile.java:146-147 never reads the block; SmallCraft.java:128-130
  // keeps ICE as a placeholder.
  if (smallCraft)
    warn(
      `${file}: ignored raw engine_type=${repr(engineCode)}; upstream SmallCraft ICE placeholder`,
    );
  const engine = { type: smallCraft ? 'ICE' : blkEngineType(engineCode) };
  const cockpit = cockpitType(getText(tags, 'cockpit_type'));

  const byArc = armorByArc(tags, smallCraft ? SMALL_CRAFT_ARCS : FIGHTER_ARCS);
  // Codes 43 to 51 are BAR for every aircraft; only fixed-wing support reads the rating.
  const armor = aerospaceArmor(tags, unitTypeRaw === 'FixedWingSupport');
  const qualifiers = aerospaceQualifiers(tags);
  const paidTonnage = smallCraft
    ? paidArmorTonnage({ tags, tonnage, techType, motionType, armor })
    : undefined;
  const equipment = locationEquipment(
    tags,
    smallCraft ? SMALL_CRAFT_EQUIPMENT : FIGHTER_EQUIPMENT,
  );
  // MiscType.createLAMBombBay registers exactly "Bomb Bay".
  const bombs = equipment.filter(
    ({ name }) => name.toLowerCase() === 'bomb bay',
  ).length;
  const craft = smallCraftFields(tags, qualifiers.transporters);

  return {
    id: unitId(chassis, model),
    chassis,
    model,
    unitType,
    subType,
    ...technology,
    era: eraOfYear(year),
    year,
    tonnage: whole === tonnage ? whole : new Float(tonnage),
    weightClass: toAerospaceCatalogWeightClassToken(
      getAerospaceWeightClass(tonnage, { unitType: unitTypeRaw }),
    ),
    motionType,
    movement,
    fuel,
    structuralIntegrity,
    engine,
    heatSinks,
    cockpit,
    armor: { ...armor, byArc, paidTonnage },
    equipment,
    ...qualifiers,
    ...(smallCraft ? craft : { hasBombBay: bombs > 0, bombCapacity: bombs }),
    mulId: parseMulId(tags),
    role: getText(tags, 'role'),
    source: getText(tags, 'source'),
    ...quirkFields(tags),
    fluff: parseFluff(tags),
    ...componentTechBases(techType, tags),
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

export const aerospace = {
  name: 'aerospace',
  strictName: 'aerospace',
  reportName: 'aerospace',
  folders: ['fighters', 'convfighter', 'smallcraft', 'vehicles'],
  unsupportedUnitTypes: UNSUPPORTED_UNIT_TYPES,
  convert,
  manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
  parity: {
    field: 'tonnage',
    suffix: '_tons',
    lastDesign: true,
    targets: [
      { chassis: 'Shilone', min: 60, max: 70 },
      { chassis: 'Stuka', min: 95, max: 105 },
      { chassis: 'Sparrowhawk', min: 25, max: 35 },
      { chassis: 'Firebird', min: 40, max: 50 },
      { chassis: 'Sabre', min: 20, max: 30 },
      { chassis: 'Sholagar', min: 30, max: 40 },
      { chassis: 'Lucifer', min: 60, max: 70 },
      { chassis: 'Slayer', min: 75, max: 85 },
      { chassis: 'Hellcat', min: 55, max: 65 },
      { chassis: 'Eagle', min: 70, max: 80 },
    ],
  },
};

export const aerospaceFamily = blkFamily(aerospace);
