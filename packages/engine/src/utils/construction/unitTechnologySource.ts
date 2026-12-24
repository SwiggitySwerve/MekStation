/**
 * Typed native MTF/BLK technology source accessors.
 *
 * Reuses existing MTF/BLK tag readers (`MTFParser.types`, `BlkParserService.helpers`,
 * `blkConstructionFields`) so callers with either parsed native objects (`IMTFParsedUnit`,
 * `ParsedMTFHeader`, `IBlkDocument`) or original pinned bytes (`string | Uint8Array`)
 * never duplicate tag parsing.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - MtfFile.java:159,164,231,737,828-909,1680-1683,1707-1710
 * - BLKFile.java:654-742; BuildingBlock.java:99-121,148,184,206-291
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  findBlkField,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import {
  type BlkSourceLine,
  extractBlkSource,
  readBlkIntBlock,
  trimBlkWhitespace,
} from '@/services/conversion/BlkParserService.helpers';
import { findMtfLine } from '@/services/conversion/MTFParser.types';
import { itemAt } from '@/utils/indexed';

import {
  type IUnitTechnologyIdentity,
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  decodeMtfUnitTechnology,
} from './unitTechnologyDecoder';

export type NativeSourceBytes = string | Uint8Array;

export type ParsedNativeMtfSource =
  | { readonly mtfSource: { readonly text: string } }
  | { readonly techBase: string; readonly rulesLevel: string };

export type ParsedNativeBlkSource = Pick<IBlkDocument, 'type' | 'year'> & {
  readonly rawTags?: Readonly<Record<string, string | readonly string[]>>;
};

export type NativeUnitTechnologySource =
  | { readonly format: 'mtf'; readonly parsed: ParsedNativeMtfSource }
  | { readonly format: 'blk'; readonly parsed: ParsedNativeBlkSource }
  | { readonly format: 'mtf' | 'blk'; readonly bytes: NativeSourceBytes };

const UTF8_DECODER = new TextDecoder('utf-8');

function isUint8Array(value: unknown): value is Uint8Array {
  return (
    ArrayBuffer.isView(value) &&
    Object.prototype.toString.call(value) === '[object Uint8Array]'
  );
}

function decodeUtf8Source(bytes: NativeSourceBytes): string {
  if (typeof bytes === 'string') return bytes;
  if (isUint8Array(bytes)) return UTF8_DECODER.decode(bytes);
  throw new UnitTechnologyDecodeError(
    'Invalid native source bytes: expected string or Uint8Array',
  );
}

function isJavaBlank(text: string): boolean {
  return (
    /^[\t-\r\u001c-\u001f\p{Zs}\p{Zl}\p{Zp}]*$/u.test(text) &&
    !/[\u00a0\u2007\u202f]/.test(text)
  );
}

function findBlockLinesCaseInsensitive(
  blockLines: Readonly<Record<string, readonly BlkSourceLine[]>>,
  name: string,
): readonly BlkSourceLine[] | undefined {
  const key = name.toLowerCase();
  for (const [tag, lines] of Object.entries(blockLines)) {
    if (tag.toLowerCase() === key) return lines;
  }
  return undefined;
}

function readMtfTechnologyFromText(text: string): IUnitTechnologyIdentity {
  const lines = text.split(/\r\n|\r|\n/);
  const techBaseLine = findMtfLine(lines, 'techbase');
  if (techBaseLine === undefined) {
    throw new UnitTechnologyDecodeError(
      'Missing required MTF "techbase:" line',
    );
  }
  const rulesLevelLine = findMtfLine(lines, 'rules level');
  if (rulesLevelLine === undefined) {
    throw new UnitTechnologyDecodeError(
      'Missing required MTF "rules level:" line',
    );
  }
  return decodeMtfUnitTechnology(techBaseLine.value, rulesLevelLine.value);
}

/**
 * Reads unit technology from a parsed MTF object (`IMTFParsedUnit`, `ParsedMTFHeader`)
 * or raw pinned MTF bytes (`string | Uint8Array`). When `mtfSource.text` is present,
 * prefers it so lossy serialized fields (e.g., `MIXED`) never mask the native chassis side.
 */
export function readMtfUnitTechnology(
  source: ParsedNativeMtfSource | NativeSourceBytes,
): IUnitTechnologyIdentity {
  if (typeof source === 'string' || isUint8Array(source)) {
    return readMtfTechnologyFromText(decodeUtf8Source(source));
  }
  if (!source || typeof source !== 'object') {
    throw new UnitTechnologyDecodeError(
      'Invalid MTF technology source: expected parsed MTF source or bytes',
    );
  }
  if ('mtfSource' in source && source.mtfSource !== undefined) {
    if (
      typeof source.mtfSource !== 'object' ||
      source.mtfSource === null ||
      typeof source.mtfSource.text !== 'string'
    ) {
      throw new UnitTechnologyDecodeError(
        'Invalid parsed MTF source: expected mtfSource.text string',
      );
    }
    return readMtfTechnologyFromText(source.mtfSource.text);
  }
  if ('techBase' in source && 'rulesLevel' in source) {
    return decodeMtfUnitTechnology(source.techBase, source.rulesLevel);
  }
  throw new UnitTechnologyDecodeError(
    'Invalid parsed MTF source: expected mtfSource.text or { techBase, rulesLevel }',
  );
}

function readBlkTechnologyFromText(text: string): IUnitTechnologyIdentity {
  const { blockLines } = extractBlkSource(text);

  // BLKFile.java:655-658 checks <year> before <type>.
  const yearBlock = findBlockLinesCaseInsensitive(blockLines, 'year');
  if (yearBlock === undefined) {
    throw new UnitTechnologyDecodeError('Missing required BLK <year> block');
  }
  const parsedYear = readBlkIntBlock(yearBlock);
  if (!parsedYear || parsedYear.lines.length === 0) {
    throw new UnitTechnologyDecodeError('Empty BLK <year> block');
  }
  const yearLine = itemAt(parsedYear.lines, 0);
  const yearValue = yearLine.value;
  if (yearValue === undefined) {
    throw new UnitTechnologyDecodeError(
      `Invalid BLK <year> value: ${JSON.stringify(yearLine.text)}`,
    );
  }

  // BLKFile.java:664-668 checks <type> and switches on getDataAsString("type")[0].
  const typeBlock = findBlockLinesCaseInsensitive(blockLines, 'type');
  if (typeBlock === undefined) {
    throw new UnitTechnologyDecodeError('Missing required BLK <type> block');
  }
  const typeLines = typeBlock
    .map(({ text: line }) => trimBlkWhitespace(line))
    .filter((line) => !isJavaBlank(line));
  if (typeLines.length === 0) {
    throw new UnitTechnologyDecodeError('Empty BLK <type> block');
  }

  return decodeBlkUnitTechnology(itemAt(typeLines, 0), yearValue);
}

/**
 * Reads unit technology from a parsed `IBlkDocument` (preferring its `rawTags` when
 * populated so case-insensitive tags and malformed `<year>` values are handled strictly)
 * or raw pinned BLK bytes (`string | Uint8Array`).
 */
export function readBlkUnitTechnology(
  source: ParsedNativeBlkSource | NativeSourceBytes,
): IUnitTechnologyIdentity {
  if (typeof source === 'string' || isUint8Array(source)) {
    return readBlkTechnologyFromText(decodeUtf8Source(source));
  }
  if (!source || typeof source !== 'object') {
    throw new UnitTechnologyDecodeError(
      'Invalid BLK technology source: expected parsed BLK document or bytes',
    );
  }

  const rawTags = source.rawTags;
  if (rawTags !== undefined && Object.keys(rawTags).length > 0) {
    const yearRead = readBlkInteger(rawTags, 'year');
    if (!yearRead.present) {
      throw new UnitTechnologyDecodeError('Missing required BLK <year> tag');
    }
    if (yearRead.value === undefined) {
      throw new UnitTechnologyDecodeError('Invalid BLK <year> tag');
    }
    const typeLines = findBlkField(rawTags, 'type');
    if (typeLines === undefined) {
      throw new UnitTechnologyDecodeError('Missing required BLK <type> tag');
    }
    if (typeLines.length === 0) {
      throw new UnitTechnologyDecodeError('Empty BLK <type> tag');
    }
    return decodeBlkUnitTechnology(itemAt(typeLines, 0), yearRead.value);
  }

  return decodeBlkUnitTechnology(source.type, source.year);
}

/** Unified typed accessor for parsed native MTF/BLK sources or original pinned bytes. */
export function readUnitTechnology(
  source: NativeUnitTechnologySource,
): IUnitTechnologyIdentity {
  if (!source || typeof source !== 'object') {
    throw new UnitTechnologyDecodeError(
      'Invalid unit technology source: expected { format, parsed | bytes }',
    );
  }
  if (source.format === 'mtf') {
    return 'bytes' in source
      ? readMtfUnitTechnology(source.bytes)
      : readMtfUnitTechnology(source.parsed);
  }
  if (source.format === 'blk') {
    return 'bytes' in source
      ? readBlkUnitTechnology(source.bytes)
      : readBlkUnitTechnology(source.parsed);
  }
  throw new UnitTechnologyDecodeError(
    `Unsupported unit technology source format: ${JSON.stringify((source as { format?: unknown }).format)}`,
  );
}
