/**
 * Cut a bundle into its members and check each one. A decoded bundle is its
 * member files joined end to end in index order, with nothing between them.
 */
import { relative, resolve, sep } from 'node:path';

import {
  assetFile,
  mountPartFile,
  type MiniatureFile,
  type MountPartFile,
} from '@/components/gameplay/miniatureAssets/pack';

import { sha256Hex } from './contract';
import { decodeBundle } from './encoding';
import { MOUNTS_FOLDER, PACK_FOLDERS, WEAPONS_FOLDER } from './manifests';
import {
  PackCheckError,
  type IExpectedBundle,
  type IIndexBundle,
  type IPackFile,
  type IPackMember,
} from './types';

const KINDS: readonly MiniatureFile[] = ['board', 'studio', 'thumbnail'];
const PIECE_LIBRARY_KINDS: readonly MountPartFile[] = [
  'boardPieces',
  'studioPieces',
];

/** True when the app's naming owner (`assetFile` or `mountPartFile`) makes
 * exactly this file name. When `folder` is specified, piece libraries are
 * accepted only in `miniature-mounts/`, and `miniature-weapons/` has no
 * previews. */
export function isModelFileName(name: string, folder?: string): boolean {
  const id = name.split('.')[0];
  if (
    KINDS.some((kind) => {
      if (kind === 'thumbnail' && folder === WEAPONS_FOLDER) return false;
      try {
        return assetFile(id, kind) === name;
      } catch {
        return false;
      }
    })
  )
    return true;
  if (folder !== undefined && folder !== MOUNTS_FOLDER) return false;
  return PIECE_LIBRARY_KINDS.some((kind) => {
    try {
      return mountPartFile(id, kind) === name;
    } catch {
      return false;
    }
  });
}

/**
 * The absolute destination of a pack path. Only a model, body, or piece-library
 * file name directly inside one of the pack folders is accepted, so nothing
 * lands anywhere else.
 */
export function safeTarget(dest: string, path: string): string {
  const parts = path.split('/');
  const [folder, name] = parts;
  const shaped =
    parts.length === 2 &&
    PACK_FOLDERS.includes(folder) &&
    isModelFileName(name, folder);
  const root = resolve(dest, shaped ? folder : '.');
  const target = resolve(root, shaped ? name : path);
  const inside = relative(root, target);
  if (!shaped || !inside || inside.startsWith('..') || inside.includes(sep))
    throw new PackCheckError(
      `${path} is outside ${PACK_FOLDERS.join('/, ')}/ or is not a model file name`,
    );
  return target;
}

/** Problems with one member's bytes, or none. */
export function memberProblem(
  file: IPackMember,
  data: Uint8Array,
): string | null {
  if (data.length !== file.bytes)
    return `${file.path} is ${data.length} bytes; the manifest records ${file.bytes}`;
  const actual = sha256Hex(data);
  if (actual !== file.sha256)
    return `${file.path} has SHA-256 ${actual}; the manifest records ${file.sha256}`;
  return null;
}

/**
 * Check a downloaded bundle against its index entry, decode it, cut it at the
 * manifest sizes and check every member. Throws before returning anything on
 * any mismatch, so a failed bundle yields no files.
 */
export async function openBundle(
  bundle: IExpectedBundle,
  entry: IIndexBundle,
  asset: Buffer,
): Promise<IPackFile[]> {
  checkBundleDigest(entry, asset);
  const data = await decodeBundle(bundle.name, asset, entry.rawBytes);
  const files: IPackFile[] = [];
  let offset = 0;
  for (const file of bundle.files) {
    const part = data.subarray(offset, offset + file.bytes);
    offset += file.bytes;
    const problem = memberProblem(file, part);
    if (problem) throw new PackCheckError(`${bundle.name}: ${problem}`);
    files.push({ path: file.path, data: part });
  }
  if (offset !== data.length)
    throw new PackCheckError(
      `${bundle.name} has ${data.length - offset} bytes after its last member`,
    );
  return files;
}

export function checkBundleDigest(entry: IIndexBundle, asset: Buffer): void {
  if (asset.length !== entry.bytes)
    throw new PackCheckError(
      `${entry.name} is ${asset.length} bytes; the index records ${entry.bytes}`,
    );
  const actual = sha256Hex(asset);
  if (actual !== entry.sha256)
    throw new PackCheckError(
      `${entry.name} has SHA-256 ${actual}; the index records ${entry.sha256}`,
    );
}
