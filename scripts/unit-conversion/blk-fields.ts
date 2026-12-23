/** Field readers that several BLK families share. */
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import type { JsonObject } from './json';
import type { BlkTags, BlkValue } from './source';

import {
  SourceError,
  filledLines,
  parseFloatText,
  repr,
  splitLines,
  strip,
  truncate,
} from './python-values';
import {
  BAR_ARMOR_CODES,
  blkTechnology,
  equipmentId,
  techSide,
} from './tables';

type Side = ReturnType<typeof techSide>;

function valueText(value: BlkValue): string {
  return typeof value === 'string' ? value : repr(value);
}

/** The first of the named blocks that holds text. */
export function getText(
  tags: BlkTags,
  ...names: readonly string[]
): string | undefined {
  for (const name of names) {
    const value = tags.get(name);
    const text = value === undefined ? '' : strip(valueText(value));
    if (text) return text;
  }
  return undefined;
}

/** Reads a number leniently: undefined for an absent or malformed value. */
export function parseNumber(value: BlkValue | undefined): number | undefined {
  return value === undefined ? undefined : parseFloatText(valueText(value));
}

/** Reads one finite number; a malformed value is an error and never a default. */
export function parseSourceNumber(name: string, value: BlkValue): number {
  const number = typeof value === 'string' ? parseFloatText(value) : undefined;
  if (number === undefined || !Number.isFinite(number))
    throw new SourceError(`Invalid BLK ${name}: ${repr(value)}`);
  return number;
}

/** Reads one whole number; `4.0` counts as whole and gives 4. */
export function parseSourceInteger(name: string, value: BlkValue): number {
  const number = parseSourceNumber(name, value);
  if (!Number.isInteger(number))
    throw new SourceError(`Invalid BLK ${name}: ${repr(value)}`);
  return truncate(number);
}

/** `parseSourceNumber` for a block that the caller knows is present. Write it as `Float`. */
export function readNumber(tags: BlkTags, name: string): number {
  return parseSourceNumber(name, requiredTag(tags, name));
}

/** `parseSourceInteger` for a block that the caller knows is present. */
export function readInteger(tags: BlkTags, name: string): number {
  return parseSourceInteger(name, requiredTag(tags, name));
}

function requiredTag(tags: BlkTags, name: string): BlkValue {
  const value = tags.get(name);
  if (value === undefined) throw new Error(`No <${name}> block to read`);
  return value;
}

/** The lines of an armor block as whole numbers; lines without a number are left out. */
export function parseArmorArray(value: BlkValue | undefined): number[] {
  if (value === undefined) return [];
  const lines = typeof value === 'string' ? filledLines(value) : value;
  return lines
    .map(parseFloatText)
    .filter((number) => number !== undefined && !Number.isNaN(number))
    .map((number) => truncate(number ?? 0));
}

export function parseMulId(tags: BlkTags): number | undefined {
  const number = parseNumber(getText(tags, 'mul id:', 'mulId'));
  return number === undefined ? undefined : truncate(number);
}

/** Adds one `quirk:location:slot:weapon` entry (MtfFile.java:645-649, BLKFile.java:225-230). */
export function appendWeaponQuirk(
  quirks: Map<string, string[]>,
  entry: string,
): void {
  const [quirk, location, slot = '', weapon, ...rest] = entry
    .split(':')
    .map(strip);
  if (
    !quirk ||
    !location ||
    !weapon ||
    rest.length > 0 ||
    !/^[0-9]+$/.test(slot) ||
    !Number.isSafeInteger(Number(slot))
  )
    throw new SourceError(`Invalid native weapon quirk: ${repr(entry)}`);
  const key = `${location}:${Number(slot)}:${weapon}`;
  quirks.set(key, [...(quirks.get(key) ?? []), quirk]);
}

/** Unit quirks and mounted-weapon quirks (BLKFile.java:218-230). */
export function quirkFields(tags: BlkTags): JsonObject {
  const quirks = filledLines(getText(tags, 'quirks') ?? '');
  const weaponQuirks = new Map<string, string[]>();
  for (const entry of splitLines(getText(tags, 'weaponQuirks') ?? ''))
    if (strip(entry)) appendWeaponQuirk(weaponQuirks, entry);
  return {
    quirks: quirks.length > 0 ? quirks : undefined,
    weaponQuirks: weaponQuirks.size > 0 ? weaponQuirks : undefined,
  };
}

export const FLUFF_FIELDS = [
  'overview',
  'capabilities',
  'deployment',
  'history',
  'manufacturer',
  'primaryFactory',
] as const;

/** The background texts of a unit, or undefined when there are none. */
export function parseFluff(
  tags: BlkTags,
  fields: readonly string[] = FLUFF_FIELDS,
): JsonObject | undefined {
  const texts = fields.flatMap((field) => {
    const text = getText(tags, field);
    return text ? [[field, text] as const] : [];
  });
  return texts.length > 0 ? Object.fromEntries(texts) : undefined;
}

/** The `System: maker` lines, in source order. */
export function parseSystemManufacturers(
  tags: BlkTags,
): ReadonlyMap<string, string> | undefined {
  const makers = new Map<string, string>();
  for (const line of splitLines(getText(tags, 'systemManufacturers') ?? '')) {
    const colon = line.indexOf(':');
    if (colon >= 0)
      makers.set(strip(line.slice(0, colon)), strip(line.slice(colon + 1)));
  }
  return makers.size > 0 ? makers : undefined;
}

export type LocatedEquipment = {
  readonly id: string;
  readonly name: string;
  readonly location: string;
};

/** Equipment in the order of `locations` ([block name, location] pairs), names unchanged. */
export function locationEquipment(
  tags: BlkTags,
  locations: readonly (readonly [block: string, location: string])[],
): LocatedEquipment[] {
  return locations.flatMap(([block, location]) => {
    const value = tags.get(block) ?? [];
    const names = typeof value === 'string' ? filledLines(value) : value;
    return names.map((name) => ({ id: equipmentId(name), name, location }));
  });
}

// Loaders that read the armor level through loadSVArmor (BLKFile.java:505-524): armor_tech_level only.
const SUPPORT_LOADERS: ReadonlySet<string | undefined> = new Set([
  'SupportTank',
  'LargeSupportTank',
  'SupportVTOL',
  'FixedWingSupport',
]);

// MegaMek 48fcb2f64 ArmorType.java:70-82,122-210: the armor codes with separate
// Inner Sphere and Clan types. Every other code has one type for both sides.
const TWO_SIDED_ARMOR_CODES: ReadonlySet<number | undefined> = new Set([
  1, 2, 3, 11, 12, 13, 19, 28, 31, 32, 33, 37, 38, 41,
]);

const PATCHWORK_BLOCK =
  /(?:_armor_type|_armor_tech|_armor_tech_level|_barrating)$/;

/** The spelling a file uses for a block; MegaMek ignores case (BuildingBlock.java:148,773-779). */
export function findTagName(tags: BlkTags, name: string): string | undefined {
  if (tags.has(name)) return name;
  const lower = name.toLowerCase();
  return [...tags.keys()].find((key) => key.toLowerCase() === lower);
}

function hasPatchworkArmor(tags: BlkTags): boolean {
  const name = findTagName(tags, 'armor_type');
  if (name !== undefined && readInteger(tags, name) === 7) return true;
  return [...tags.keys()].some((key) =>
    PATCHWORK_BLOCK.test(key.toLowerCase()),
  );
}

/** The armor side a file states itself (BLKFile.java:505-524,1950-1959). */
function statedArmorSide(tags: BlkTags): Side | undefined {
  const name =
    findTagName(tags, 'armor_tech_level') ??
    (SUPPORT_LOADERS.has(getText(tags, 'UnitType'))
      ? undefined
      : findTagName(tags, 'armor_tech'));
  if (name === undefined) return undefined;
  return isClanTechLevel(readInteger(tags, name)) ? 'CLAN' : 'INNER_SPHERE';
}

/** The tech rating blocks of support units and their fields. */
export const TECH_RATINGS = [
  ['structural_tech_rating', 'structuralTechRating'],
  ['engine_tech_rating', 'engineTechRating'],
  ['armor_tech_rating', 'armorTechRating'],
] as const;

/** The armor code after loading: Small Craft read standard armor as aerospace armor (BLKSmallCraftFile.java:154-161). */
export function loadArmorCode(tags: BlkTags, code: number): number {
  return code === 0 && getText(tags, 'UnitType') === 'SmallCraft' ? 41 : code;
}

/** The armor code the unit's loader uses (BLKFile.java:501-525). */
function loadedArmorCode(tags: BlkTags): number | undefined {
  const unitType = getText(tags, 'UnitType');
  const armor = findTagName(tags, 'armor_type');
  if (armor !== undefined) return loadArmorCode(tags, readInteger(tags, armor));
  if (!SUPPORT_LOADERS.has(unitType)) return loadArmorCode(tags, 0);
  const bar = findTagName(tags, 'barrating');
  if (bar === undefined) return undefined;
  const rating = readInteger(tags, bar);
  return rating >= 2 ? BAR_ARMOR_CODES[rating - 2] : undefined;
}

/**
 * The `componentTechBases` field. A Mixed unit states its chassis side and, when
 * `tags` are given, its armor side. Another unit states only an armor side that
 * differs from its own, and only for armor that has two sides.
 */
export function componentTechBases(
  type: string | undefined,
  tags?: BlkTags,
): JsonObject {
  const technology = blkTechnology(type);
  const chassis = techSide(technology.chassisTechBase);
  // Patchwork armor has one side per location, so the unit has no single one.
  const single = tags !== undefined && !hasPatchworkArmor(tags);
  if (technology.isMixedTech) {
    const armor = single ? (statedArmorSide(tags) ?? chassis) : undefined;
    return { componentTechBases: { chassis, armor } };
  }
  const armor = single ? statedArmorSide(tags) : undefined;
  if (
    tags === undefined ||
    armor === undefined ||
    armor === chassis ||
    !TWO_SIDED_ARMOR_CODES.has(loadedArmorCode(tags))
  )
    return {};
  return { componentTechBases: { armor } };
}

// The loaders are cited in mtf-component-vocabulary.json, which owns this table.
const ENGINE_SIDE: ReadonlyMap<string, string> = new Map(
  Object.entries(vocabulary.blkEngineSide.loaders),
);

/** The engine side of a Mixed unit that does not state one; undefined for any other unit. */
function mixedClanEngine(tags: BlkTags): boolean | undefined {
  const type = getText(tags, 'type', 'Type');
  if (type === undefined) return undefined;
  const technology = blkTechnology(type);
  const unitType = getText(tags, 'UnitType');
  if (!technology.isMixedTech || unitType === undefined) return undefined;
  const side = ENGINE_SIDE.get(unitType);
  if (side === undefined)
    throw new SourceError(
      `No pinned engine-side rule for Mixed BLK UnitType ${repr(unitType)}`,
    );
  return side === 'chassis' && techSide(technology.chassisTechBase) === 'CLAN';
}

function clanEngine(tags: BlkTags): boolean | undefined {
  const value = tags.get('clan_engine');
  if (value === undefined) return mixedClanEngine(tags);
  const text = strip(valueText(value)).toLowerCase();
  if (text !== 'true' && text !== 'false')
    throw new SourceError(`Invalid BLK clan_engine: ${repr(value)}`);
  return text === 'true';
}

/** The Omni, engine-side and transporter facts that a file states. */
export function sourceQualifiers(tags: BlkTags): JsonObject {
  const transporters = tags.get('transporters');
  return {
    isOmni: tags.has('omni') ? true : undefined,
    clanEngine: clanEngine(tags),
    transporters:
      transporters === undefined
        ? undefined
        : filledLines(valueText(transporters)),
  };
}

/**
 * The BAR rating fields (EquipmentType.java:128-136, BLKFile.java:501-513);
 * `blkArmorType` gives the type. The
 * rating comes only from `barrating`; a rating that the armor code implies but
 * the file does not state is written as `barMaterialRating`.
 */
export function barArmorFields(
  tags: BlkTags,
  code: number | undefined,
  readsBarRating = true,
): JsonObject {
  const material = code === undefined ? -1 : BAR_ARMOR_CODES.indexOf(code);
  const stated = readsBarRating
    ? parseNumber(getText(tags, 'barrating'))
    : undefined;
  const barRating =
    stated !== undefined && stated > 0 ? truncate(stated) : undefined;
  return {
    barRating,
    barMaterialRating:
      readsBarRating && material >= 0 && material + 2 !== barRating
        ? material + 2
        : undefined,
  };
}
