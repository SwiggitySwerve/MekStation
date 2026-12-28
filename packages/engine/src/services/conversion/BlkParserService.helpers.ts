import { itemAt } from '@/utils/indexed';
import { parseBlkWeaponQuirkEntries } from '@/utils/serialization/weaponQuirkParsing';

import {
  BLK_EQUIPMENT_BLOCK_TAGS,
  BLK_UNIT_TYPE_MAP,
  type IBlkDocument,
} from '../../types/formats/BlkFormat';
import { AerospaceSubType } from '../../types/unit/AerospaceInterfaces';
import { UnitType } from '../../types/unit/BattleMechInterfaces';
import { javaTrim } from './MTFParser.types';

export type BlkRawTags = Record<string, string | string[]>;

/** Java String.trim / Double.parseDouble remove only characters through U+0020. */
export const trimBlkWhitespace = javaTrim;

function removeBlkComments(content: string): string {
  return content
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
}

/** A source line as BufferedReader.readLine returns it, untrimmed, with its 1-based line number in the file. */
export interface BlkSourceLine {
  readonly text: string;
  readonly number: number;
}

/**
 * The file's lines as pinned MegaMek 48fcb2f64 BuildingBlock.readInputStream
 * reads them (BuildingBlock.java:99-121): split on \r\n, \r or \n, and a line
 * that starts with # after String.trim is a comment. Blank lines stay here;
 * each block reader drops them.
 */
function readNativeBlkLines(content: string): BlkSourceLine[] {
  return content
    .split(/\r\n|\r|\n/)
    .map((text, index) => ({ text, number: index + 1 }))
    .filter(({ text }) => !trimBlkWhitespace(text).startsWith('#'));
}

function isBlkEquipmentBlock(tagName: string): boolean {
  return BLK_EQUIPMENT_BLOCK_TAGS.some(
    (block) => tagName.toLowerCase() === block.toLowerCase(),
  );
}

export interface BlkSource {
  readonly tags: BlkRawTags;
  /** Each block's lines as pinned BuildingBlock reads them (readNativeBlkLines), for every family. */
  readonly blockLines: Readonly<Record<string, readonly BlkSourceLine[]>>;
}

export function extractBlkTags(content: string): BlkRawTags {
  return extractBlkSource(content).tags;
}

export function extractBlkSource(content: string): BlkSource {
  // Classify before legacy preprocessing can discard native CR/Unicode lines.
  const nativeLines = readNativeBlkLines(content);
  const native = readBlkTags(nativeLines.map(({ text }) => text).join('\n'));
  const blockLines: Record<string, readonly BlkSourceLine[]> = {};
  for (const [tag, { text, startLine }] of Object.entries(native.blocks)) {
    blockLines[tag] = text.split('\n').map((line, index) => ({
      text: line,
      number: itemAt(nativeLines, startLine + index).number,
    }));
  }
  return {
    tags:
      mapBlkUnitType(getBlkString(native.tags.UnitType) ?? '') ===
      UnitType.PROTOMECH
        ? native.tags
        : readBlkTags(removeBlkComments(content)).tags,
    blockLines,
  };
}

function readBlkTags(content: string): {
  tags: BlkRawTags;
  /** Each tag's untrimmed text and the 0-based line of content it starts on. */
  blocks: Record<string, { text: string; startLine: number }>;
} {
  const tags: BlkRawTags = {};
  const blocks: Record<string, { text: string; startLine: number }> = {};
  const tagPattern = /<([^>]+)>([\s\S]*?)<\/\1>/g;
  let line = 0;
  let scanned = 0;
  let match;
  while ((match = tagPattern.exec(content)) !== null) {
    const tagName = itemAt(match, 1).trim();
    const tagContent = itemAt(match, 2).trim();
    const start = match.index + itemAt(match, 1).length + 2;
    for (; scanned < start; scanned++) if (content[scanned] === '\n') line++;
    blocks[tagName] = { text: itemAt(match, 2), startLine: line };
    if (isBlkEquipmentBlock(tagName)) {
      tags[tagName] = splitBlkLines(tagContent);
    } else if (tagContent.includes('\n')) {
      const lines = splitBlkLines(tagContent);
      tags[tagName] = lines.every((line) => !isNaN(parseFloat(line)))
        ? tagContent
        : lines;
    } else {
      tags[tagName] = tagContent;
    }
  }
  // UnitType may follow equipment blocks. Keep other families' existing parsing.
  if (
    mapBlkUnitType(getBlkString(tags.UnitType) ?? '') === UnitType.PROTOMECH
  ) {
    for (const [tag, { text }] of Object.entries(blocks)) {
      if (!isBlkEquipmentBlock(tag)) continue;
      tags[tag] = text
        .split('\n')
        .map(trimBlkWhitespace)
        .filter((line) => line.length > 0);
    }
  }
  return { tags, blocks };
}

export function mapBlkUnitType(unitTypeStr: string): UnitType | undefined {
  if (BLK_UNIT_TYPE_MAP[unitTypeStr]) return BLK_UNIT_TYPE_MAP[unitTypeStr];
  const lowerStr = unitTypeStr.toLowerCase();
  for (const [key, value] of Object.entries(BLK_UNIT_TYPE_MAP)) {
    if (key.toLowerCase() === lowerStr) return value;
  }
  return undefined;
}

/**
 * Structural integrity for an aerospace unit: the single SI rule owner.
 * The aerospace handlers call it on a parsed document, whose own
 * structuralIntegrity is the raw tag; the aerospace store and the definition
 * mapper call it through aerospaceStructuralIntegrity.
 *
 * Fighters, conventional fighters and FixedWingSupport always derive SI and
 * ignore any structural_integrity tag, as MegaMek does: its fighter loaders
 * never read the tag, and its writer emits it only for small craft and
 * JumpShips (BLKFile.java:1070-1072). Every other aerospace family (small
 * craft, capital ships) keeps its explicit value, or 0 without one.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - Aero.java:804-808: max(floor(weight / 10), walk MP), walk MP = SafeThrust
 *   (BLKConvFighterFile.java:153, AeroSpaceFighter.java:127)
 * - FixedWingSupport.java:135-138: SI = walk MP
 * - BLKSmallCraftFile.java:125-128: small craft read the explicit tag
 */
export function resolveAerospaceStructuralIntegrity(
  document: Pick<
    IBlkDocument,
    'unitType' | 'tonnage' | 'safeThrust' | 'structuralIntegrity'
  >,
): number {
  const walkMP = document.safeThrust ?? 0;
  switch (document.unitType.toLowerCase()) {
    case 'fixedwingsupport':
      return walkMP;
    case 'aero':
    case 'aerospacefighter':
    case 'convfighter':
      return Math.max(Math.floor(document.tonnage / 10), walkMP);
    default:
      return document.structuralIntegrity ?? 0;
  }
}

/** BLK unit type the SI owner keys on, per construction sub-type. */
const BLK_UNIT_TYPE_BY_AEROSPACE_SUBTYPE: Record<AerospaceSubType, string> = {
  [AerospaceSubType.AEROSPACE_FIGHTER]: 'AeroSpaceFighter',
  [AerospaceSubType.CONVENTIONAL_FIGHTER]: 'ConvFighter',
  [AerospaceSubType.SMALL_CRAFT]: 'SmallCraft',
};

/**
 * resolveAerospaceStructuralIntegrity for editor state: ASF and conventional
 * fighters max(floor(t / 10), safe thrust), FixedWingSupport safe thrust,
 * small craft the explicit value.
 */
export function aerospaceStructuralIntegrity(unit: {
  readonly aerospaceSubType: AerospaceSubType;
  readonly isFixedWingSupport?: boolean;
  readonly tonnage: number;
  readonly safeThrust: number;
  readonly structuralIntegrity?: number;
}): number {
  return resolveAerospaceStructuralIntegrity({
    unitType: unit.isFixedWingSupport
      ? 'FixedWingSupport'
      : BLK_UNIT_TYPE_BY_AEROSPACE_SUBTYPE[unit.aerospaceSubType],
    tonnage: unit.tonnage,
    safeThrust: unit.safeThrust,
    structuralIntegrity: unit.structuralIntegrity,
  });
}

export function getBlkString(
  value: string | string[] | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.join('\n');
  return value.trim() || undefined;
}

export function parseBlkNumber(
  value: string | string[] | undefined,
): number | undefined {
  if (value === undefined) return undefined;
  const str = Array.isArray(value) ? value[0] : value;
  const num = parseFloat(String(str));
  return isNaN(num) ? undefined : num;
}

/**
 * Java Integer.parseInt: an optional sign and decimal digits, within the int
 * range. It reads each UTF-16 unit with Character.digit(char, 10), so any BMP
 * Nd digit counts and an astral digit does not: its surrogate halves are not
 * digits.
 */
export function parseJavaInt(token: string): number | undefined {
  const match = /^([+-]?)(\p{Nd}+)$/u.exec(token);
  if (!match || /[\ud800-\udfff]/.test(token)) return undefined;
  let magnitude = 0;
  for (const digit of itemAt(match, 2))
    magnitude = magnitude * 10 + digitValue(digit);
  const value = match[1] === '-' ? 0 - magnitude : magnitude;
  return isJavaInt(value) ? value : undefined;
}

/** Shared range for native integer fields and typed editor values. */
export function isJavaInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= -2147483648 &&
    value <= 2147483647
  );
}

/** Unicode lays out each Nd run as 0-9 in order, runs back to back. */
function digitValue(digit: string): number {
  let code = digit.codePointAt(0) ?? 0;
  let offset = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(code - 1))) {
    code--;
    offset++;
  }
  return offset % 10;
}

/**
 * Java String.isBlank: every char is Character.isWhitespace, which is true
 * for tab to carriage return, U+001C-U+001F and space separators other than
 * the no-break spaces U+00A0, U+2007 and U+202F.
 */
export function isJavaBlank(text: string): boolean {
  return (
    /^[\t-\r\u001c-\u001f\p{Zs}\p{Zl}\p{Zp}]*$/u.test(text) &&
    !/[\u00a0\u2007\u202f]/.test(text)
  );
}

/** One slot line of an integer block: Java-trimmed, with Integer.parseInt's value, or undefined where it refused the line. */
export interface BlkIntLine {
  readonly number: number;
  readonly text: string;
  readonly value: number | undefined;
}

/**
 * A message about one BLK source line in MTF's form (mtfLineError): its file
 * line number, its JSON-quoted text and the rule. Separators other than the
 * space, control characters such as NEL and DEL that JSON quoting leaves raw,
 * and format characters such as a BOM are escaped too, so no character
 * MegaMek refused is invisible.
 */
export function blkLineMessage(
  line: { readonly number: number; readonly text: string },
  rule: string,
): string {
  const text = JSON.stringify(line.text).replace(
    /[\p{Z}\p{Cc}\p{Cf}]/gu,
    (char) =>
      char === ' '
        ? char
        : char
            .split('')
            .map(
              (unit) =>
                `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`,
            )
            .join(''),
  );
  return `line ${line.number} ${text}: ${rule}`;
}

/**
 * The rule text for an armor line Integer.parseInt refuses, given the block's
 * values. MegaMek's infantry loader never reads the armor block.
 */
export function blkArmorRefusedRule(
  unitType: UnitType,
  armor: readonly number[],
): string {
  const effect =
    unitType === UnitType.INFANTRY
      ? 'MegaMek never reads an infantry armor block; MekStation still skips the line, moves later values up and zeroes the first value if one was read before it'
      : 'MegaMek skips the line, moves later values up and zeroes the first value if one was read before it';
  return `armor is not an integer; ${effect}, reading [${armor.join(', ')}]`;
}

export interface BlkIntBlock {
  readonly values: readonly number[];
  readonly lines: readonly BlkIntLine[];
}

/**
 * The BLK integer-block owner: pinned MegaMek 48fcb2f64
 * BuildingBlock.getDataAsInt (BuildingBlock.java:245-291) over the lines
 * readInputStream keeps (:99-121). Each line is trimmed as String.trim does
 * and a blank one is dropped; every other line is one slot, and commas are
 * removed before Integer.parseInt. A line it refuses is logged and skipped:
 * later values move up a slot, the last slot stays 0, and slot 0 is set to 0
 * at that point. A present but empty block reads [0]; an absent one is
 * undefined. See BlkParser.RULES.md.
 */
export function readBlkIntBlock(
  block: readonly BlkSourceLine[] | undefined,
): BlkIntBlock | undefined {
  if (block === undefined) return undefined;
  const lines = block
    .map(({ text, number }) => ({ number, text: trimBlkWhitespace(text) }))
    .filter(({ text }) => !isJavaBlank(text))
    .map((line) => ({
      ...line,
      value: parseJavaInt(line.text.replace(/,/g, '')),
    }));
  if (lines.length === 0) return { values: [0], lines };
  const values = new Array<number>(lines.length).fill(0);
  let slot = 0;
  for (const { value } of lines) {
    if (value === undefined) values[0] = 0;
    else values[slot++] = value;
  }
  return { values, lines };
}

/**
 * One warning per non-empty `... Equipment` block no BLK reader knows. MegaMek
 * reads blocks by name (BLKTankFile.java:207-238) and passes over the rest
 * without a message. `slotless_equipment` (BLKFile.loadSlotlessEquipment) and
 * `Sponson Turret Equipment` are not reported.
 */
export function unknownBlkEquipmentBlockWarnings(
  rawTags: BlkRawTags,
): readonly string[] {
  return Object.entries(rawTags).flatMap(([tagName, value]) => {
    const unknown =
      / equipment$/i.test(tagName) &&
      !isBlkEquipmentBlock(tagName) &&
      tagName.toLowerCase() !== 'sponson turret equipment';
    const items = unknown ? parseBlkLineList(value) : undefined;
    return items
      ? [`Ignored unknown equipment block <${tagName}>: ${items.join(', ')}`]
      : [];
  });
}

export function parseBlkEquipmentBlocks(
  rawTags: BlkRawTags,
): Record<string, readonly string[]> {
  const equipment: Record<string, string[]> = {};
  for (const [tagName, value] of Object.entries(rawTags)) {
    if (isBlkEquipmentBlock(tagName)) {
      const locationName = tagName.replace(/ Equipment$/, '');
      equipment[locationName] = Array.isArray(value)
        ? value
        : splitBlkLines(value);
    }
  }
  return equipment;
}

export function parseBlkLineList(
  value: string | string[] | undefined,
): readonly string[] | undefined {
  if (value === undefined) return undefined;
  const items = Array.isArray(value)
    ? value.filter((v) => v.length > 0)
    : splitBlkLines(value);
  return items.length > 0 ? items : undefined;
}

export function parseBlkWeaponQuirks(
  value: string | string[] | undefined,
): Readonly<Record<string, readonly string[]>> | undefined {
  if (value === undefined) return undefined;
  const lines = Array.isArray(value) ? value : splitBlkLines(value);
  const result = parseBlkWeaponQuirkEntries(lines);
  return Object.keys(result).length > 0 ? result : undefined;
}

function splitBlkLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
