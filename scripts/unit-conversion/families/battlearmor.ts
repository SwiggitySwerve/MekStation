/**
 * Battle armor, following BLKBattleArmorFile and BattleArmor of MegaMek.
 *
 * Block names are read without regard to case. The squad size stands in
 * `tonnage`; the suit class is `weightClass`.
 */
import { parseBlkMovementMode } from '@/services/conversion/blkConstructionFields';
import { BA_MANIPULATOR_ITEM_NAMES } from '@/utils/construction/battlearmor/manipulators';
import { BA_MOTIVE_EQUIPMENT_BY_MOTION } from '@/utils/construction/battlearmor/propulsionSync';
import { BATTLE_ARMOR_WEIGHT_CLASS_TABLE } from '@/utils/construction/battlearmor/weightClass';

import type { Unit } from '../catalog';
import type { JsonObject } from '../json';
import type { BlkFile, BlkTags } from '../source';

import { getText, parseFluff, parseMulId, quirkFields } from '../blk-fields';
import { blkFamily, pick } from '../catalog';
import { Float } from '../json';
import {
  SourceError,
  parseFloatText,
  parseIntText,
  repr,
  splitLines,
  strip,
} from '../python-values';
import {
  blkArmorType,
  blkTechFields,
  equipmentId,
  eraOfYear,
  unitId,
} from '../tables';

const MOUNT_LOCATIONS: ReadonlyMap<string, string> = new Map([
  ['Body', 'BODY'],
  ['RA', 'RIGHT_ARM'],
  ['LA', 'LEFT_ARM'],
  ['TU', 'TURRET'],
]);

const MOUNT_FLAGS: ReadonlyMap<string, string> = new Map([
  ['DWP', 'isDWPMounted'],
  ['SSWM', 'isSquadSupportWeapon'],
  ['APM', 'isAPMMounted'],
]);

const ABILITIES: ReadonlySet<string> = new Set([
  'SwarmMek',
  'SwarmWeaponMek',
  'StopSwarm',
  'LegAttack',
  'SwarmInfantry',
]);

const AP_MOUNTS: ReadonlySet<string> = new Set([
  'BAAPMount',
  'Anti-Personnel Weapon Mount',
  'BAArmoredGlove',
]);

const MODULAR_MOUNTS: ReadonlySet<string> = new Set([
  'BAModularWeaponMount',
  'BAMWMount',
  'Standard Modular Weapon Mount',
]);

// The catalog drops the infantry prefix of MegaMek's movement modes.
const MOTION_NAMES: ReadonlyMap<string, string> = new Map([
  ['INF_JUMP', 'JUMP'],
  ['INF_LEG', 'GROUND'],
  ['INF_UMU', 'UMU'],
  ['INF_MOTORIZED', 'MOTORIZED'],
]);

/** The equipment a motion type needs; added when the file does not list it. */
const PROPULSION: ReadonlyMap<string, string> = new Map(
  Object.entries(BA_MOTIVE_EQUIPMENT_BY_MOTION).map(([motion, name]) => [
    motion.toUpperCase(),
    name,
  ]),
);

type Mount = JsonObject & {
  readonly id: string;
  readonly name: string;
  readonly location: string;
};

/** A block as one text; only blocks whose name ends in `Equipment` are lists. */
function blockText(tags: BlkTags, name: string): string | undefined {
  const value = tags.get(name);
  return value === undefined || typeof value === 'string' ? value : repr(value);
}

/** A whole number that the file writes with digits only; `4.0` is refused. */
function integer(
  tags: BlkTags,
  name: string,
  fallback?: string,
  signed = false,
): number {
  const raw = blockText(tags, name) ?? fallback;
  const pattern = signed ? /^[+-]?\p{Nd}+$/u : /^\+?\p{Nd}+$/u;
  const value =
    raw !== undefined && pattern.test(raw) ? parseIntText(raw) : undefined;
  if (value === undefined)
    throw new SourceError(`missing or invalid <${name}>: ${repr(raw)}`);
  return value;
}

function equipmentSize(text: string, line: string): Float {
  const size = parseFloatText(text);
  if (size === undefined || !Number.isFinite(size) || size < 0)
    throw new SourceError(`invalid equipment size: ${repr(line)}`);
  return new Float(size);
}

/** One `Name:suffix:...` mount line. An unknown suffix rejects the source. */
function parseMount(line: string): Mount {
  const parts = strip(line).split(':');
  const name = strip(parts.shift() ?? '');
  if (!name) throw new SourceError(`empty equipment name: ${repr(line)}`);
  const item: Record<string, string | number | boolean | Float> = {};
  let location = 'NONE';
  for (let part = parts.shift(); part !== undefined; part = parts.shift()) {
    const mounted = MOUNT_LOCATIONS.get(part);
    const flag = MOUNT_FLAGS.get(part);
    if (mounted !== undefined) {
      if (location !== 'NONE')
        throw new SourceError(`multiple mount locations: ${repr(line)}`);
      location = mounted;
    } else if (flag !== undefined) {
      item[flag] = true;
    } else if (/^Shots\p{Nd}+#$/u.test(part)) {
      item.shots = parseIntText(part.slice(5, -1)) ?? 0;
    } else if (part.toUpperCase() === 'SIZE' && parts.length === 1) {
      item.size = equipmentSize(parts.pop() ?? '', line);
    } else {
      throw new SourceError(`unsupported equipment suffix: ${repr(line)}`);
    }
  }
  return { id: equipmentId(name), name, location, ...item };
}

/** The mounts of one block, without its blank lines. */
export function parseMounts(lines: readonly string[]): Mount[] {
  return lines.filter((line) => strip(line)).map(parseMount);
}

type ArmManipulators = {
  readonly rightArm: string | null;
  readonly leftArm: string | null;
};

/** The first manipulator of each arm (BattleArmor.java:1820-1828). */
export function armManipulators(mounts: readonly Mount[]): ArmManipulators {
  const first = (arm: string) =>
    mounts.find(
      (item) =>
        item.location === arm && BA_MANIPULATOR_ITEM_NAMES.has(item.name),
    )?.name ?? null;
  return { rightArm: first('RIGHT_ARM'), leftArm: first('LEFT_ARM') };
}

function blockLines(tags: BlkTags, name: string): readonly string[] {
  const value = tags.get(name) ?? [];
  return typeof value === 'string' ? splitLines(value) : value;
}

/** The squad block, the trooper blocks and the slotless block, each mount with its block. */
function readEquipment(tags: BlkTags, squad: string, count: number) {
  const troopers = Array.from(
    { length: count },
    (_, index) => `Trooper ${index + 1}`,
  );
  return [squad, ...troopers, 'NONE'].flatMap((group) => {
    let lines = blockLines(
      tags,
      group === 'NONE'
        ? 'slotless_equipment'
        : `${group.toLowerCase()} equipment`,
    );
    // BLKFile strips legacy locations from slotless mounts.
    if (group === 'NONE')
      lines = lines.map((line) =>
        line.replace(/:(?:Body|LA|RA|TU|OMNI)(?=:|$)/g, ''),
      );
    return parseMounts(lines).map((item) => ({
      ...item,
      unitLocation: group,
    }));
  });
}

function readArmor(tags: BlkTags) {
  const perTrooper = integer(tags, 'armor');
  // Without a code the armor is the standard battle armor, code 28.
  const type = blkArmorType(tags.get('armor_type') ?? '28');
  const techTag = ['armor_tech_level', 'armor_tech'].find((tag) =>
    tags.has(tag),
  );
  return {
    type,
    perTrooper,
    sourceTechLevel: techTag
      ? integer(tags, techTag, undefined, true)
      : undefined,
  };
}

function turretFields(tags: BlkTags): JsonObject {
  const turret = blockText(tags, 'turret');
  if (turret === undefined) return {};
  const match = /^(Modular|Configurable|Standard):(\p{Nd}+)$/iu.exec(turret);
  if (!match) throw new SourceError(`unsupported turret: ${repr(turret)}`);
  const [, kind = '', size = ''] = match;
  return {
    turretSize: parseIntText(size),
    hasModularTurret: kind.toLowerCase() !== 'standard',
  };
}

function booleanBlock(tags: BlkTags, name: string): boolean {
  const text = (blockText(tags, name) ?? 'false').toLowerCase();
  if (text !== 'true' && text !== 'false')
    throw new SourceError(`invalid boolean <${name}>`);
  return text === 'true';
}

function exoskeletonFields(tags: BlkTags, clan: boolean) {
  const isExoskeleton = booleanBlock(tags, 'exoskeleton');
  const clanExoWithoutHarJel = booleanBlock(tags, 'clan_exo_without_harjel');
  if (clanExoWithoutHarJel && !(clan && isExoskeleton))
    throw new SourceError(
      'Clan exo without HarJel requires a Clan exoskeleton',
    );
  return { isExoskeleton, clanExoWithoutHarJel };
}

/** The construction facts, checked in the order that decides which error is reported. */
function readConstruction(tags: BlkTags) {
  const year = integer(tags, 'year');
  const count = integer(tags, 'trooper count');
  const weight = integer(tags, 'weightclass');
  const weightClass = BATTLE_ARMOR_WEIGHT_CLASS_TABLE.find(
    (entry) => entry.code === weight,
  )?.catalogToken;
  if (count < 1 || count > 6 || weightClass === undefined)
    throw new SourceError(
      'unsupported battle armor squad size or weight class',
    );
  const chassisType = (blockText(tags, 'chassis') ?? '').toUpperCase();
  const mode = parseBlkMovementMode(blockText(tags, 'motion_type'));
  if ((chassisType !== 'BIPED' && chassisType !== 'QUAD') || mode === 'NONE')
    throw new SourceError('missing or unsupported battle armor chassis/motion');
  const motionType = MOTION_NAMES.get(mode) ?? mode;
  const groundMP = integer(tags, 'cruisemp');
  const jumpMP = integer(tags, 'jumpingmp', '0');
  const armor = readArmor(tags);

  const tech = blockText(tags, 'type') ?? '';
  const clan =
    tech.startsWith('Clan') || tech.startsWith('Mixed (Clan Chassis)');
  const squad = clan ? 'Point' : 'Squad';
  const equipment = readEquipment(tags, squad, count);
  // Abilities and mounts count only what the file lists, not added propulsion.
  const names = equipment.map((item) => item.name);
  const propulsion = PROPULSION.get(motionType);
  if (propulsion && !names.includes(propulsion))
    equipment.push({
      id: equipmentId(propulsion),
      name: propulsion,
      location: 'NONE',
      unitLocation: 'NONE',
    });
  const manipulators = armManipulators(
    equipment.filter((item) => item.unitLocation === squad),
  );
  const turret = turretFields(tags);

  return {
    year,
    weightClass,
    chassisType,
    motionType,
    movement: {
      groundMP,
      jumpMP,
      umuMP: motionType === 'UMU' ? jumpMP : 0,
      vtolMP: motionType === 'VTOL' ? jumpMP : 0,
    },
    tonnage: count,
    squadSize: count,
    armorPerTrooper: armor.perTrooper,
    armor,
    manipulators,
    hasAntiPersonnelMount: names.some((name) => AP_MOUNTS.has(name)),
    hasModularWeaponMount: names.some((name) => MODULAR_MOUNTS.has(name)),
    abilities: names.filter((name) => ABILITIES.has(name)),
    equipment,
    clanChassis: clan,
    ...exoskeletonFields(tags, clan),
    ...turret,
  };
}

/** Adds each block under its name in lower case; the last one of a name wins. */
function anyCase(tags: BlkTags): BlkTags {
  return new Map([
    ...tags,
    ...[...tags].map(([name, value]) => [name.toLowerCase(), value] as const),
  ]);
}

function convert(source: BlkFile): Unit | undefined {
  const tags = anyCase(source.tags);
  if (getText(tags, 'unittype') !== 'BattleArmor') return undefined;

  const { year, ...construction } = readConstruction(tags);
  const chassis = getText(tags, 'name');
  if (!chassis) throw new SourceError('missing required <Name> tag');
  const model = getText(tags, 'model') ?? '';

  return {
    id: unitId(chassis, model),
    chassis,
    model,
    unitType: 'BattleArmor',
    ...blkTechFields(blockText(tags, 'type'), year),
    era: eraOfYear(year),
    year,
    ...construction,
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
  'weightClass',
  'squadSize',
  'bv',
  'motionType',
  'role',
  'source',
  'mulId',
];

export const battlearmor = {
  name: 'battlearmor',
  strictName: 'battlearmor',
  strictText: true,
  strictUtf8: true,
  reportName: 'battlearmor',
  folders: ['battlearmor'],
  convert,
  manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
  parity: {
    field: 'squadSize',
    suffix: '_squad',
    targets: [
      { chassis: 'Elemental Battle Armor', min: 4, max: 6 },
      { chassis: 'Gnome Battle Armor', min: 3, max: 5 },
      { chassis: 'Kage Light Battle Armor', min: 3, max: 5 },
      { chassis: 'Marauder Battle Armor', min: 3, max: 5 },
      { chassis: 'Phalanx Battle Armor', min: 3, max: 5 },
      { chassis: 'Salamander Battle Armor', min: 3, max: 5 },
      { chassis: 'Sloth Battle Armor', min: 3, max: 5 },
      { chassis: 'Achileus Light Battle Armor', min: 3, max: 5 },
      { chassis: 'Cavalier Battle Armor', min: 3, max: 5 },
      { chassis: 'Sylph Battle Armor', min: 3, max: 5 },
    ],
  },
};

export const battlearmorFamily = blkFamily(battlearmor);
