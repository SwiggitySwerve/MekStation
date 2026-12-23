/** The one reader of the pinned MegaMek unit files: BLK blocks and MTF lines. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { compareText } from './json';
import {
  SPACE,
  SourceError,
  filledLines,
  splitLines,
  strip,
} from './python-values';

export interface SourceFile {
  /** Path below the mekfiles folder, with forward slashes. */
  readonly path: string;
  /** Path as it appears in messages. */
  readonly file: string;
  readonly bytes: Buffer;
}

/** A block whose name ends in `Equipment` is a list of lines; every other block is one text. */
/** The text of a block; the lines of a block whose name ends in `Equipment`. */
export type BlkValue = string | readonly string[];
export type BlkTags = ReadonlyMap<string, BlkValue>;

export interface BlkFile extends SourceFile {
  readonly tags: BlkTags;
}

/** Orders paths folder by folder, as Python's `sorted(paths)` does; a plain text sort differs. */
export function comparePaths(left: string, right: string): number {
  const leftParts = left.split('/');
  const rightParts = right.split('/');
  const length = Math.min(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const order = compareText(leftParts[index] ?? '', rightParts[index] ?? '');
    if (order !== 0) return order;
  }
  return leftParts.length - rightParts.length;
}

/** Every file below a folder with one of the extensions, as sorted paths relative to it. */
export function listFiles(
  folder: string,
  extensions: readonly string[],
): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && extensions.includes(path.extname(entry.name)),
    )
    .map((entry) =>
      path
        .relative(folder, path.join(entry.parentPath, entry.name))
        .replaceAll(path.sep, '/'),
    )
    .sort(comparePaths);
}

/** The extension of the unit files in a mekfiles folder. */
export function sourceExtension(folder: string): '.mtf' | '.blk' {
  return folder === 'meks' ? '.mtf' : '.blk';
}

/** Reads the source files of one mekfiles folder in order; a missing folder is an error. */
export function* readSources(
  mekfiles: string,
  folder: string,
): Generator<SourceFile> {
  const root = path.join(mekfiles, folder);
  if (!existsSync(root))
    throw new SourceError(`Source folder not found: ${root}`);
  for (const name of listFiles(root, [sourceExtension(folder)])) {
    const file = path.join(root, name);
    yield { path: `${folder}/${name}`, file, bytes: readFileSync(file) };
  }
}

/** SHA-256 with Windows line ends read as Unix ones, so a checkout setting cannot change it. */
export function sourceHash(bytes: Buffer): string {
  const text = bytes.toString('latin1').replaceAll('\r\n', '\n');
  return createHash('sha256').update(text, 'latin1').digest('hex');
}

/**
 * Decodes UTF-8 and keeps a byte order mark, as Python does. A strict read
 * rejects a file with invalid bytes; the other read puts U+FFFD in their place.
 */
export function decodeUtf8(bytes: Buffer, strict: boolean): string {
  try {
    return new TextDecoder('utf-8', { fatal: strict, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new SourceError('The file is not valid UTF-8');
  }
}

function readText(bytes: Buffer, strict: boolean): string {
  return decodeUtf8(bytes, strict).replace(/\r\n?/g, '\n');
}

const BLOCK = new RegExp(
  `<([^/][^>]*)>[${SPACE}]*(.*?)[${SPACE}]*</\\1>`,
  'gs',
);

/**
 * Reads the `<Name>value</Name>` blocks of a BLK text, without its `#` lines.
 *
 * `extractBlkTags` of the app is not used: it turns every multi-line value into
 * a list and drops its empty lines, so 5,536 of the 5,552 pinned files differ.
 */
export function parseBlkTags(text: string): BlkTags {
  const content = splitLines(text)
    .filter((line) => !strip(line).startsWith('#'))
    .join('\n');
  const tags = new Map<string, BlkValue>();
  for (const [, rawName = '', rawValue = ''] of content.matchAll(BLOCK)) {
    const name = strip(rawName);
    const value = strip(rawValue);
    tags.set(name, name.endsWith('Equipment') ? filledLines(value) : value);
  }
  return tags;
}

export function readBlkFile(source: SourceFile, strictUtf8 = false): BlkFile {
  return { ...source, tags: parseBlkTags(readText(source.bytes, strictUtf8)) };
}

/** The lines of an MTF file. Only `\n`, `\r\n` and `\r` end a line here. */
export function readMtfLines(source: SourceFile): string[] {
  const lines = readText(source.bytes, true).split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
