/**
 * ProtoMechs.
 *
 * Armor values stand in the order Head, Torso, Right Arm, Left Arm, Legs and an
 * optional Main Gun. A main gun exists only when its armor value does.
 */
import { parseBlkMovementMode } from '@/services/conversion/blkConstructionFields';
import {
  getProtoWeightClass,
  toProtoCatalogWeightClassToken,
} from '@/utils/construction/protomech/weightClass';

import type { Unit, Warn } from '../catalog';
import type { JsonObject } from '../json';
import type { BlkFile, BlkTags } from '../source';

import {
  getText,
  locationEquipment,
  parseFluff,
  parseMulId,
  parseSourceInteger,
  quirkFields,
  readInteger,
  readNumber,
} from '../blk-fields';
import { blkFamily, pick } from '../catalog';
import { Float } from '../json';
import { SourceError, filledLines, repr, strip } from '../python-values';
import { blkArmorType, blkTechFields, eraOfYear, unitId } from '../tables';

const ARMOR_LOCATIONS = [
  'HEAD',
  'TORSO',
  'RIGHT_ARM',
  'LEFT_ARM',
  'LEGS',
  'MAIN_GUN',
] as const;

const EQUIPMENT_BLOCKS: readonly (readonly [string, string])[] = [
  ['Head Equipment', 'HEAD'],
  ['Torso Equipment', 'TORSO'],
  ['Right Arm Equipment', 'RIGHT_ARM'],
  ['Left Arm Equipment', 'LEFT_ARM'],
  ['Legs Equipment', 'LEGS'],
  ['Body Equipment', 'BODY'],
  ['Main Gun Equipment', 'MAIN_GUN'],
];

const REQUIRED = [
  'Name',
  'year',
  'tonnage',
  'type',
  'motion_type',
  'cruiseMP',
  'armor',
] as const;

function readMotion(tags: BlkTags): string {
  const text = getText(tags, 'motion_type');
  const motion = parseBlkMovementMode(text);
  if (motion === 'NONE')
    throw new SourceError(
      `Invalid ProtoMek motion_type: ${repr(text?.toUpperCase())}`,
    );
  return motion;
}

function readArmor(tags: BlkTags) {
  const values = filledLines(getText(tags, 'armor') ?? '').map((value) =>
    parseSourceInteger('armor', value),
  );
  if (values.length !== 5 && values.length !== 6)
    throw new SourceError(
      'Incorrect ProtoMek armor array length: expected 5 or 6',
    );
  const code = tags.has('armor_type') ? readInteger(tags, 'armor_type') : 0;
  const techTag = ['armor_tech_level', 'armor_tech'].find((tag) =>
    tags.has(tag),
  );
  return {
    // Code 0 and no code both mean the standard ProtoMek armor, code 42.
    type: blkArmorType(code || 42),
    byLocation: Object.fromEntries(
      values.map((value, index) => [ARMOR_LOCATIONS[index], value]),
    ),
    sourceTechLevel: techTag ? readInteger(tags, techTag) : undefined,
  };
}

/** The numeric and movement facts, checked in the order that decides which error is reported. */
function readConstruction(tags: BlkTags) {
  const missing = REQUIRED.find((tag) => !getText(tags, tag));
  if (missing) throw new SourceError(`Missing required ProtoMek <${missing}>`);
  const year = readInteger(tags, 'year');
  const tonnage = readNumber(tags, 'tonnage');
  if (tonnage <= 0)
    throw new SourceError('Invalid ProtoMek tonnage: must be positive');
  const motionType = readMotion(tags);
  const armor = readArmor(tags);
  return {
    year,
    tonnage: Number.isInteger(tonnage) ? tonnage : new Float(tonnage),
    weightClass: toProtoCatalogWeightClassToken(getProtoWeightClass(tonnage)),
    motionType,
    isGlider: motionType === 'WIGE',
    isQuad: motionType === 'QUAD',
    hasMainGun: 'MAIN_GUN' in armor.byLocation,
    armor,
    movement: {
      cruiseMP: readInteger(tags, 'cruiseMP'),
      jumpMP: tags.has('jumpingMP') ? readInteger(tags, 'jumpingMP') : 0,
    },
  };
}

function convert({ tags, file }: BlkFile, warn: Warn): Unit | undefined {
  const unitType = getText(tags, 'UnitType');
  if (unitType !== 'ProtoMek' && unitType !== 'ProtoMech') return undefined;

  const construction = readConstruction(tags);
  const chassis = getText(tags, 'Name') ?? '';
  const model = getText(tags, 'Model', 'model') ?? '';

  // BLKProtoMekFile.java:93-95 always builds a fusion engine.
  const engineCode = tags.get('engine_type');
  if (engineCode !== undefined && strip(String(engineCode)) !== '0')
    warn(
      `${file}: ignored raw engine_type=${repr(engineCode)}; ProtoMek loader uses fusion`,
    );

  // MegaMek ignores the main gun block when the location is absent.
  const equipment = locationEquipment(
    tags,
    EQUIPMENT_BLOCKS.filter(
      ([, location]) => location !== 'MAIN_GUN' || construction.hasMainGun,
    ),
  );
  const mainGun = equipment.filter(({ location }) => location === 'MAIN_GUN');

  return {
    id: unitId(chassis, model),
    chassis,
    model,
    unitType: 'ProtoMech',
    ...blkTechFields(getText(tags, 'type'), construction.year),
    era: eraOfYear(construction.year),
    ...construction,
    hasInterfaceCockpit:
      getText(tags, 'interface_cockpit')?.toLowerCase() === 'true',
    engine: { type: 'FUSION' },
    equipment,
    mainGun:
      mainGun.length > 0
        ? { weapons: mainGun.map(({ id, name }) => ({ id, name })) }
        : undefined,
    mulId: parseMulId(tags),
    role: getText(tags, 'role'),
    source: getText(tags, 'source'),
    ...quirkFields(tags),
    fluff: parseFluff(tags),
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
  'weightClass',
  'motionType',
  'isGlider',
  'hasMainGun',
  'role',
  'source',
  'mulId',
];

export const protomech = {
  name: 'protomechs',
  strictName: 'protomeks',
  strictText: true,
  reportName: 'protomech',
  folders: ['protomeks'],
  convert,
  manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
  parity: {
    field: 'tonnage',
    suffix: '_tons',
    targets: [
      { chassis: 'Minotaur', min: 8, max: 10 },
      { chassis: 'Roc', min: 6, max: 8 },
      { chassis: 'Siren', min: 2, max: 4 },
      { chassis: 'Centaur', min: 4, max: 6 },
      { chassis: 'Basilisk', min: 6, max: 8 },
      { chassis: 'Harpy', min: 1, max: 3 },
      { chassis: 'Gorgon', min: 7, max: 9 },
      { chassis: 'Satyr', min: 3, max: 5 },
      { chassis: 'Hobgoblin Ultraheavy ProtoMech', min: 9, max: 11 },
      { chassis: 'Sprite Ultraheavy ProtoMech', min: 14, max: 16 },
    ],
  },
};

export const protomechFamily = blkFamily(protomech);
