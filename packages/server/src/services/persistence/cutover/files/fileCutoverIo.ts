/**
 * Filesystem access for the file cutover adapter. Every access walks the
 * explicit relative path from the given root with `lstat`, so a symbolic
 * link, junction, hard link or non-file anywhere on the path fails closed.
 * Nothing here lists a directory. Writes are exclusive-create only, so an
 * existing destination is never overwritten. See RULES.md §Filesystem.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { IFileCutoverFailure } from '@/services/persistence/cutover/files/fileCutoverTypes';

import { FileCutoverFailureCode } from '@/services/persistence/cutover/files/fileCutoverTypes';

import { checkRelativePath, resolveUnderRoot } from './fileCutoverPaths';

export interface IReadFile {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  /** `dev:ino`, used to detect two paths naming one file. */
  readonly identity: string;
}

export type ProbeResult =
  | { readonly state: 'absent' }
  | ({ readonly state: 'present' } & IReadFile)
  | { readonly state: 'failed'; readonly failure: IFileCutoverFailure };

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

const failed = (
  code: FileCutoverFailureCode,
  relativePath: string,
  detail: string,
): ProbeResult => ({
  state: 'failed',
  failure: { code, path: relativePath, detail },
});

/** Rejects a root that is itself a link or not a directory. */
export async function checkRoot(
  root: string,
  label: string,
): Promise<IFileCutoverFailure | null> {
  try {
    const stat = await fs.lstat(path.resolve(root));
    if (stat.isSymbolicLink()) {
      return {
        code: FileCutoverFailureCode.Link,
        path: label,
        detail: 'root is a link',
      };
    }
    if (!stat.isDirectory()) {
      return {
        code: FileCutoverFailureCode.NotAFile,
        path: label,
        detail: 'root is not a directory',
      };
    }
    return null;
  } catch (error) {
    return {
      code: FileCutoverFailureCode.Missing,
      path: label,
      detail: `root unavailable (${errorCode(error) ?? 'error'})`,
    };
  }
}

/**
 * Reads `relativePath` under `root` when every segment is a real directory
 * or file. Missing files report `absent`; the caller decides whether that
 * is a failure.
 */
export async function probeFile(
  root: string,
  relativePath: string,
): Promise<ProbeResult> {
  const unsafe = checkRelativePath(relativePath);
  if (unsafe) return { state: 'failed', failure: unsafe };
  const target = resolveUnderRoot(root, relativePath);
  if (!target) {
    return failed(
      FileCutoverFailureCode.PathEscape,
      relativePath,
      'leaves root',
    );
  }
  const segments = relativePath.split('/');
  let current = path.resolve(root);
  let walked = '';
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    const last = index === segments.length - 1;
    let stat;
    try {
      stat = await fs.lstat(current, { bigint: true });
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return { state: 'absent' };
      return failed(
        FileCutoverFailureCode.Missing,
        relativePath,
        `unreadable (${errorCode(error) ?? 'error'})`,
      );
    }
    if (stat.isSymbolicLink()) {
      return failed(
        FileCutoverFailureCode.Link,
        relativePath,
        `${segments.slice(0, index + 1).join('/')} is a link`,
      );
    }
    if (!last && !stat.isDirectory()) {
      return failed(
        FileCutoverFailureCode.NotAFile,
        relativePath,
        `${segments.slice(0, index + 1).join('/')} is not a directory`,
      );
    }
    if (last && !stat.isFile()) {
      return failed(
        FileCutoverFailureCode.NotAFile,
        relativePath,
        'not a file',
      );
    }
    if (last && stat.nlink > BigInt(1)) {
      return failed(
        FileCutoverFailureCode.Link,
        relativePath,
        'hard-linked file',
      );
    }
    if (last) walked = `${stat.dev}:${stat.ino}`;
  }
  const handle = await fs.open(target, 'r');
  try {
    const before = await handle.stat({ bigint: true });
    if (`${before.dev}:${before.ino}` !== walked) {
      return failed(
        FileCutoverFailureCode.SourceChanged,
        relativePath,
        'file replaced between check and open',
      );
    }
    const bytes = new Uint8Array(await handle.readFile());
    if (BigInt(bytes.byteLength) !== before.size) {
      return failed(
        FileCutoverFailureCode.SourceChanged,
        relativePath,
        'size changed while reading',
      );
    }
    return {
      state: 'present',
      bytes,
      sha256: sha256Hex(bytes),
      identity: `${before.dev}:${before.ino}`,
    };
  } finally {
    await handle.close();
  }
}

/**
 * Creates `relativePath` under `root` with exactly `bytes`. Parent
 * directories are created one segment at a time and must not be links.
 * The file is opened with `wx`, so an existing file is never replaced.
 */
export async function writeNewFile(
  root: string,
  relativePath: string,
  bytes: Uint8Array,
): Promise<IFileCutoverFailure | null> {
  const unsafe = checkRelativePath(relativePath);
  if (unsafe) return unsafe;
  const target = resolveUnderRoot(root, relativePath);
  if (!target) {
    return {
      code: FileCutoverFailureCode.PathEscape,
      path: relativePath,
      detail: 'leaves root',
    };
  }
  const segments = relativePath.split('/');
  let current = path.resolve(root);
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    try {
      await fs.mkdir(current);
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error;
    }
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return {
        code: FileCutoverFailureCode.Link,
        path: relativePath,
        detail: 'destination parent is a link or not a directory',
      };
    }
  }
  try {
    await fs.writeFile(target, bytes, { flag: 'wx' });
  } catch (error) {
    if (errorCode(error) === 'EEXIST') {
      return {
        code: FileCutoverFailureCode.DestinationConflict,
        path: relativePath,
        detail: 'destination appeared during copy',
      };
    }
    throw error;
  }
  return null;
}
