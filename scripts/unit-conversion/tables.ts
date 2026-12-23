import type { IUnitTechnologyIdentity } from '@/utils/construction/unitTechnologyDecoder';

/**
 * Decisions that more than one unit family shares: technology, era, codes and ids.
 *
 * A fact that the app already owns is imported. The era table and the two id
 * rules are here because the app's versions give other answers; README.md names
 * both places.
 */
import { TechBase } from '@/types/enums/TechBase';
import armorCodes from '@/types/formats/blk-armor-codes.json';
import engineCodes from '@/types/formats/blk-engine-codes.json';
import {
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
} from '@/utils/construction/unitTechnologyDecoder';

import type { JsonObject } from './json';
import type { BlkValue } from './source';

import { SourceError, parseIntText, repr, strip } from './python-values';

/** The contract spelling of a tech side. */
export function techSide(side: TechBase): 'CLAN' | 'INNER_SPHERE' {
  return side === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE';
}

/** Decodes a BLK `<type>` text. `year` matters only for the bare text `IS`. */
export function blkTechnology(
  type: string | undefined,
  year = 0,
): IUnitTechnologyIdentity {
  if (type === undefined) throw new SourceError('missing required <type> tag');
  try {
    return decodeBlkUnitTechnology(type, year);
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    throw new SourceError(`Unsupported BLK tech type: ${repr(type)}`);
  }
}

/** The `techBase` and `rulesLevel` fields of a BLK unit. */
export function blkTechFields(
  type: string | undefined,
  year: number,
): JsonObject {
  const technology = blkTechnology(type, year);
  return {
    techBase: technology.isMixedTech
      ? 'MIXED'
      : techSide(technology.chassisTechBase),
    rulesLevel: technology.rulesLevel.toUpperCase(),
  };
}

const ARMOR_BY_CODE: ReadonlyMap<number, string> = new Map(
  Object.entries(armorCodes).map(([code, name]) => [Number(code), name]),
);

/** The nine BAR armor codes in order; the first is rating 2 (EquipmentType.java:128-136). */
export const BAR_ARMOR_CODES: readonly number[] = [...ARMOR_BY_CODE]
  .filter(([, name]) => name === 'BAR')
  .map(([code]) => code);

/**
 * Decodes a BLK armor code (EquipmentType.java:85-136); only an absent code is
 * Standard. Pass the block itself: `getText` makes an empty block look absent.
 */
export function blkArmorType(code: BlkValue | number | undefined): string {
  if (code === undefined) return 'STANDARD';
  const number = typeof code === 'string' ? parseIntText(code) : code;
  const name =
    typeof number === 'number' ? ARMOR_BY_CODE.get(number) : undefined;
  if (name === undefined)
    throw new SourceError(`Unsupported BLK armor_type code: ${repr(code)}`);
  return name;
}

const ENGINE_BY_CODE: ReadonlyMap<string, string> = new Map(
  Object.entries(engineCodes),
);

/**
 * Decodes a BLK engine code (BLKFile.java:538-568); only an absent code is
 * Fusion. Pass the block itself, as for `blkArmorType`.
 */
export function blkEngineType(code: BlkValue | undefined): string {
  if (code === undefined) return 'FUSION';
  const name =
    typeof code === 'string' ? ENGINE_BY_CODE.get(strip(code)) : undefined;
  if (name === undefined)
    throw new SourceError(`Unsupported BLK engine_type code: ${repr(code)}`);
  return name;
}

const ERA_STARTS: readonly (readonly [year: number, era: string])[] = [
  [3152, 'ILCLAN'],
  [3081, 'DARK_AGE'],
  [3068, 'CIVIL_WAR'],
  [3050, 'CLAN_INVASION'],
  [2781, 'SUCCESSION_WARS'],
  [2571, 'STAR_LEAGUE'],
  [2005, 'AGE_OF_WAR'],
];

export function eraOfYear(year: number): string {
  const row = ERA_STARTS.find(([start]) => year >= start);
  return row ? row[1] : 'EARLY_SPACEFLIGHT';
}

function trimDashes(text: string): string {
  return text.replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
}

/** The catalog id of a design. */
export function unitId(chassis: string, model: string): string {
  const name = `${chassis}-${model}`.toLowerCase();
  return trimDashes(name.replace(/[ /]/g, '-').replace(/[()'".,]/g, ''));
}

/** The catalog id of an equipment name as a source file writes it. */
export function equipmentId(name: string): string {
  const id = trimDashes(
    name
      .toLowerCase()
      .replaceAll('(clan)', 'clan')
      .replaceAll('(is)', 'is')
      .replaceAll('(inner sphere)', 'is')
      .replace(/[/ ]/g, '-')
      .replace(/[()'"]/g, ''),
  )
    // New MTF display spellings of identities already used by the catalog.
    .replace(/^improved-atm-(3|6|9|12)$/, 'iatm-$1')
    .replace(/^(prototype-er-(?:small|medium)-laser)-cp$/, '$1')
    .replace(
      /^prototype-rocket-launcher-(10|15)$/,
      'clrocketlauncher$1prototype',
    )
    .replace(/^rifle-cannon,-(heavy|medium|light)$/, '$1-rifle');
  return id === 'primitive-prototype-autocannon-10' ? 'ac-10p' : id;
}
