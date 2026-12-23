/**
 * Conventional infantry platoons (BLKInfantryFile). A file has no tonnage; the
 * platoon is `squadn` squads of `squad_size` soldiers.
 */
import { SPEC_TAG_TROOPS } from '@/utils/construction/infantry/libraryMappingHelpers';
import { getInfantryKitDivisor } from '@/utils/construction/infantry/nativeArmorKits';

import type { BlkFamily, Unit } from '../../catalog';
import type { JsonObject } from '../../json';
import type { BlkFile, BlkTags } from '../../source';

import {
  componentTechBases,
  getText,
  parseFluff,
  quirkFields,
} from '../../blk-fields';
import { blkFamily, pick } from '../../catalog';
import { SourceError, repr } from '../../python-values';
import { validate } from '../../schema';
import { blkTechFields, equipmentId, eraOfYear, unitId } from '../../tables';
import {
  FIELD_EQUIPMENT,
  INFANTRY_WEAPONS,
  TROOPER_EQUIPMENT,
} from './equipment-names';
import { infantryMotion } from './motion';
import { infantryNumber, infantryNumberOr } from './number';
import { readProtection } from './protection';

const REQUIRED = [
  'Name',
  'year',
  'type',
  'squad_size',
  'squadn',
  'motion_type',
  'Primary',
] as const;

const TAG_WEAPONS: ReadonlySet<string> = new Set([
  'infantrytag',
  'infantry tag',
  'tag (light, man-portable)',
]);

/** The lines of an `...Equipment` block; empty when the file has none. */
function lines(tags: BlkTags, block: string): readonly string[] {
  const value = tags.get(block);
  return value === undefined || typeof value === 'string' ? [] : value;
}

function readWeapons(tags: BlkTags) {
  const primary = getText(tags, 'Primary') ?? '';
  const secondary = getText(tags, 'Secondary');
  if (tags.has('Secondary') && secondary === undefined)
    throw new SourceError('Empty infantry <Secondary> tag');
  for (const weapon of [primary, secondary])
    if (weapon !== undefined && !INFANTRY_WEAPONS.has(weapon.toLowerCase()))
      throw new SourceError(`Unsupported infantry weapon: ${repr(weapon)}`);
  return {
    primary: { id: equipmentId(primary), name: primary },
    secondary:
      secondary === undefined
        ? undefined
        : {
            id: equipmentId(secondary),
            name: secondary,
            count: infantryNumberOr(tags, 'secondn', 0),
          },
  };
}

/** The stated equipment in source order, with duplicates. */
function readEquipment(tags: BlkTags) {
  const blocks = [
    ['Troopers Equipment', 'TROOPERS'],
    ['Field Guns Equipment', 'FIELD_GUNS'],
  ] as const;
  const equipment = blocks.flatMap(([block, location]) =>
    lines(tags, block).map((name) => ({
      id: equipmentId(name),
      name,
      location,
      isRearMounted: false,
    })),
  );
  for (const { name, location } of equipment) {
    const known =
      location === 'FIELD_GUNS'
        ? FIELD_EQUIPMENT.has(name.toLowerCase())
        : TROOPER_EQUIPMENT.has(name.toLowerCase()) ||
          getInfantryKitDivisor(name) !== undefined;
    if (!known)
      throw new SourceError(`Unsupported infantry equipment: ${repr(name)}`);
  }
  return equipment;
}

function convert({ tags }: BlkFile): Unit | undefined {
  if (getText(tags, 'UnitType') !== 'Infantry') return undefined;

  const missing = REQUIRED.find((tag) => !getText(tags, tag));
  if (missing)
    throw new SourceError(`Missing required infantry <${missing}> tag`);
  const chassis = getText(tags, 'Name') ?? '';
  const model = getText(tags, 'Model', 'model') ?? '';
  const year = infantryNumber('year', tags.get('year'), { minimum: 1 });
  const type = getText(tags, 'type') ?? '';
  const technology = blkTechFields(type, year);

  const squadSize = infantryNumber('squad_size', tags.get('squad_size'), {
    minimum: 1,
  });
  const squadCount = infantryNumber('squadn', tags.get('squadn'), {
    minimum: 1,
  });

  const motiveType = getText(tags, 'motion_type') ?? '';
  const motion = infantryMotion(motiveType);
  const weapons = readWeapons(tags);
  const equipment = readEquipment(tags);
  const fieldGuns = lines(tags, 'Field Guns Equipment').map((name) => ({
    id: equipmentId(name),
    name,
  }));
  const {
    augmentations,
    prostheticEnhancements,
    prostheticEnhancementCounts,
    ...armor
  } = readProtection(
    tags,
    lines(tags, 'Troopers Equipment'),
    motion.beastDivisor,
  );

  // Java applies the specialization block after the motion and TAG defaults.
  const implied = TAG_WEAPONS.has(weapons.secondary?.name.toLowerCase() ?? '')
    ? motion.specializations | SPEC_TAG_TROOPS
    : motion.specializations;
  const specializations = infantryNumberOr(tags, 'specialization', implied);

  const mulTag = ['mul id:', 'mulId'].find((tag) => tags.has(tag));
  const mulId =
    mulTag === undefined
      ? undefined
      : infantryNumber(mulTag, tags.get(mulTag), { minimum: -1 });

  const unit: Unit = {
    id: unitId(chassis, model),
    chassis,
    model,
    unitType: 'Infantry',
    ...technology,
    era: eraOfYear(year),
    year,
    motionType: motion.motionType,
    platoon: {
      squadSize,
      squadCount,
      totalTroopers: squadSize * squadCount,
    },
    primaryWeapon: weapons.primary,
    armorKit: armor.armorKit,
    motiveType,
    equipment,
    customArmorDamageDivisor: armor.customArmorDamageDivisor,
    damageDivisor: armor.damageDivisor,
    armorFlags: armor.armorFlags,
    effectiveArmorFlags: armor.effectiveArmorFlags,
    specializations,
    augmentations,
    prostheticEnhancements,
    prostheticEnhancementCounts,
    secondaryWeapon: weapons.secondary,
    fieldGuns: fieldGuns.length > 0 ? fieldGuns : undefined,
    beastMount: motion.motionType === 'BEAST' ? motiveType : undefined,
    customArmorName: tags.get('armor_name'),
    srmMunition: tags.get('srmMunition'),
    disposableWeapon: tags.get('disposableWeapon'),
    mulId,
    role: getText(tags, 'role'),
    source: getText(tags, 'source'),
    fluff: parseFluff(tags, [
      'overview',
      'capabilities',
      'deployment',
      'history',
      'manufacturer',
    ]),
    ...quirkFields(tags),
    ...componentTechBases(type),
  };
  const errors = validate('unit', unit);
  if (errors.length > 0)
    throw new SourceError(`Invalid infantry output: ${repr(errors)}`);
  return unit;
}

function manifestEntry(unit: Unit): JsonObject {
  const platoon = unit.platoon as JsonObject;
  return pick({ ...unit, ...platoon, bv: null }, [
    'id',
    'chassis',
    'model',
    'unitType',
    'techBase',
    'era',
    'year',
    'motionType',
    'squadSize',
    'squadCount',
    'totalTroopers',
    'bv',
    'specializations',
    'role',
    'source',
    'mulId',
  ]);
}

export const infantry = {
  name: 'infantry',
  strictName: 'infantry',
  strictText: true,
  strictUtf8: true,
  reportName: 'infantry',
  folders: ['infantry'],
  convert,
  manifestEntry,
  parity: {
    suffix: '',
    targets: (
      [
        ['Clan Anti-Infantry', 3, 6, 'squadSize'],
        ['Field Gun Infantry', 2, 4, 'squadCount'],
        ['Clan Space Marine', 3, 6, 'squadSize'],
        ['Clan Foot Point', 4, 6, 'squadSize'],
        ['Clan Heavy Foot Infantry', 4, 6, 'squadSize'],
        ['Clan Jump Point', 4, 6, 'squadSize'],
        ["Anti-'Mech Jump Infantry", 5, 8, 'squadSize'],
        ['AA Jump Infantry', 5, 8, 'squadSize'],
        ['AA Mechanized Infantry', 4, 7, 'squadSize'],
        ['Bandit Motorized Point', 4, 6, 'squadSize'],
      ] as const
    ).map(([chassis, min, max, field]) => ({ chassis, min, max, field })),
  },
} satisfies BlkFamily;

export const infantryFamily = blkFamily(infantry);
