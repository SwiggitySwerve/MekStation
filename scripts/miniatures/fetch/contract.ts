/**
 * Pure checks for the pin and the pack index. Anything that is not exactly
 * the published shape is rejected, so a changed contract fails loudly.
 */
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

import { PACK_ENCODING } from './encoding';
import {
  galleryBundleName,
  mountsBundleName,
  THUMBNAILS_BUNDLE,
  WEAPONS_BUNDLE,
} from './names';
import {
  PackCheckError,
  type IFileDigest,
  type IIndexBundle,
  type IPackIndex,
  type IPackLocation,
  type IPackMember,
  type IPackPin,
} from './types';

const SHA256 = /^[0-9a-f]{64}$/;

export const sha256Hex = (data: Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

export type Fields = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function record(value: unknown, where: string): Fields {
  if (!isRecord(value)) throw new PackCheckError(`${where} is not an object`);
  return value;
}

/** The value as an object with exactly these keys. */
export function exactObject(
  value: unknown,
  keys: readonly string[],
  where: string,
): Fields {
  const fields = record(value, where);
  for (const key of keys)
    if (!(key in fields)) throw new PackCheckError(`${where} lacks "${key}"`);
  for (const key of Object.keys(fields))
    if (!keys.includes(key))
      throw new PackCheckError(`${where} has an extra field "${key}"`);
  return fields;
}

export function text(fields: Fields, key: string, where: string): string {
  const value = fields[key];
  if (typeof value !== 'string' || !value)
    throw new PackCheckError(`${where}.${key} is not a non-empty string`);
  return value;
}

export function list(fields: Fields, key: string, where: string): unknown[] {
  const value = fields[key];
  if (!Array.isArray(value))
    throw new PackCheckError(`${where}.${key} is not a list`);
  return value;
}

function byteCount(value: unknown, where: string, field = 'bytes'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new PackCheckError(
      `${where}.${field} is not a whole number of bytes`,
    );
  return value;
}

function hash(value: unknown, where: string, allowEmpty = false): string {
  if (
    typeof value !== 'string' ||
    !(SHA256.test(value) || (allowEmpty && !value))
  )
    throw new PackCheckError(`${where}.sha256 is not a lowercase SHA-256`);
  return value;
}

/** A `{ sha256, bytes }` pair inside a larger object. */
export function digestOf(fields: Fields, where: string): IFileDigest {
  return {
    sha256: hash(fields.sha256, where),
    bytes: byteCount(fields.bytes, where),
  };
}

export function parsePin(value: unknown): IPackPin {
  const where = 'config/miniature-packs.json';
  const pin = exactObject(
    value,
    ['repository', 'tag', 'baseUrl', 'index'],
    where,
  );
  const index = exactObject(pin.index, ['sha256', 'bytes'], `${where} index`);
  const sha256 = hash(index.sha256, `${where} index`, true);
  const bytes = byteCount(index.bytes, `${where} index`);
  if (!sha256 && bytes !== 0)
    throw new PackCheckError(`${where} index has a size but no hash`);
  const baseUrl = text(pin, 'baseUrl', where);
  if (!/^https:\/\//.test(baseUrl))
    throw new PackCheckError(`${where} baseUrl is not an https address`);
  return {
    repository: text(pin, 'repository', where),
    tag: text(pin, 'tag', where),
    baseUrl,
    index: { sha256, bytes },
  };
}

export const isPublished = (pin: IPackPin): boolean => pin.index.sha256 !== '';

/**
 * Where to read the pack: `--from` (a folder or an http(s) address) or the
 * pinned release, which is refused until the pin records the index hash.
 */
export function resolvePackLocation(
  pin: IPackPin,
  from: string | null,
): IPackLocation {
  if (from !== null)
    return /^https?:\/\//.test(from)
      ? { kind: 'url', location: from }
      : { kind: 'folder', location: resolve(from) };
  if (!isPublished(pin))
    throw new PackCheckError(
      `The miniature pack ${pin.repository}@${pin.tag} is not published yet: ` +
        'config/miniature-packs.json has no index hash. Use --from <folder or URL> ' +
        'to read a local copy or a mirror.',
    );
  return { kind: 'url', location: pin.baseUrl };
}

/** When the pin records the index, the bytes read must be exactly that file. */
export function checkIndexDigest(data: Uint8Array, pin: IPackPin): void {
  if (!isPublished(pin)) return;
  if (data.length !== pin.index.bytes || sha256Hex(data) !== pin.index.sha256)
    throw new PackCheckError(
      `index.json does not match the pin: expected ${pin.index.bytes} bytes with ` +
        `SHA-256 ${pin.index.sha256}, read ${data.length} bytes with ${sha256Hex(data)}`,
    );
}

function parseMember(value: unknown, where: string): IPackMember {
  const member = exactObject(value, ['path', 'bytes', 'sha256'], where);
  return { path: text(member, 'path', where), ...digestOf(member, where) };
}

const BUNDLE_FIELDS = ['name', 'bytes', 'sha256', 'rawBytes', 'files'];

/**
 * One index entry. `key` is the field that identifies a gallery body or a
 * mount base, and the entry's name must be exactly the name that key implies.
 */
function parseBundle(
  value: unknown,
  where: string,
  expectedName: (fields: Fields) => string,
  key?: string,
): IIndexBundle {
  const bundle = exactObject(
    value,
    key ? [key, ...BUNDLE_FIELDS] : BUNDLE_FIELDS,
    where,
  );
  const name = text(bundle, 'name', where);
  const expected = expectedName(bundle);
  if (name !== expected)
    throw new PackCheckError(`${where} is named ${name}; expected ${expected}`);
  return {
    name,
    ...digestOf(bundle, `${where} ${name}`),
    rawBytes: byteCount(bundle.rawBytes, `${where} ${name}`, 'rawBytes'),
    files: list(bundle, 'files', name).map((file, i) =>
      parseMember(file, `${name} file ${i}`),
    ),
  };
}

/**
 * The format 3 index: `{ version: 3, tag, encoding: "br", thumbnails, gallery,
 * mounts, weapons }`. Returned as one list in contract order (gallery, mounts,
 * weapons, thumbnails) so planning does not depend on the index layout.
 */
export function parseIndex(value: unknown): IPackIndex {
  const where = 'index.json';
  const { version } = record(value, where);
  if (version !== 3)
    throw new PackCheckError(`${where} version ${String(version)} is not 3`);
  const index = exactObject(
    value,
    [
      'version',
      'tag',
      'encoding',
      'thumbnails',
      'gallery',
      'mounts',
      'weapons',
    ],
    where,
  );
  if (index.encoding !== PACK_ENCODING)
    throw new PackCheckError(
      `${where} encoding ${JSON.stringify(index.encoding)} is not "${PACK_ENCODING}"`,
    );
  const keyed = (
    field: 'gallery' | 'mounts',
    key: string,
    nameOf: (id: string) => string,
  ) =>
    list(index, field, where).map((entry, i) => {
      const at = `${where} ${field} ${i}`;
      return parseBundle(entry, at, (b) => nameOf(text(b, key, at)), key);
    });
  const bundles = [
    ...keyed('gallery', 'referenceId', galleryBundleName),
    ...keyed('mounts', 'baseId', mountsBundleName),
    parseBundle(index.weapons, `${where} weapons`, () => WEAPONS_BUNDLE),
    parseBundle(
      index.thumbnails,
      `${where} thumbnails`,
      () => THUMBNAILS_BUNDLE,
    ),
  ];
  const seen = new Set<string>();
  for (const bundle of bundles) {
    if (seen.has(bundle.name))
      throw new PackCheckError(`${where} lists ${bundle.name} twice`);
    seen.add(bundle.name);
  }
  return {
    version: 3,
    tag: text(index, 'tag', where),
    encoding: PACK_ENCODING,
    bundles,
  };
}
