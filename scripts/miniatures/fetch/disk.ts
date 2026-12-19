/**
 * File work for the fetch: read the committed manifests, check files already
 * on disk (streamed, a bounded number at once), and write through a temporary
 * name and a rename. This file owns the temporary name the cleanup removes.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import {
  GALLERY_FOLDER,
  MANIFEST_NAME,
  MOUNTS_FOLDER,
  parseManifests,
} from './manifests';
import { inPool } from './pool';
import { PackCheckError, type IFileDigest, type IPackManifests } from './types';

/** How many files are checked at once when looking for files already present. */
export const PRESENT_CHECKS_AT_ONCE = 8;

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new PackCheckError(`Could not read ${path}: ${describe(error)}`);
  }
}

/** The two committed manifests under `root` (normally `public`). */
export async function readManifests(root: string): Promise<IPackManifests> {
  return parseManifests(
    await readJson(join(root, GALLERY_FOLDER, MANIFEST_NAME)),
    await readJson(join(root, MOUNTS_FOLDER, MANIFEST_NAME)),
  );
}

/** The file system calls used to check a present file; tests replace them. */
export interface IDiskIo {
  stat(path: string): Promise<{ size: number; isFile(): boolean }>;
  /** SHA-256 of the file, lowercase hex. */
  hash(path: string): Promise<string>;
}

export const nodeDiskIo: IDiskIo = {
  stat: (path) => stat(path),
  hash: (path) =>
    new Promise((done, fail) => {
      const digest = createHash('sha256');
      createReadStream(path)
        .on('error', fail)
        .on('data', (chunk) => digest.update(chunk))
        .on('end', () => done(digest.digest('hex')));
    }),
};

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * True when the file exists with exactly this size and SHA-256, false when it
 * does not exist or differs. Any other error stops the run with the file
 * named, so a low open-file limit never turns into a silent re-download.
 */
export async function fileIsRight(
  path: string,
  digest: IFileDigest,
  io: IDiskIo = nodeDiskIo,
): Promise<boolean> {
  try {
    const info = await io.stat(path);
    if (!info.isFile())
      throw new PackCheckError(`${path} is not a regular file`);
    if (info.size !== digest.bytes) return false;
    return (await io.hash(path)) === digest.sha256;
  } catch (error) {
    if (error instanceof PackCheckError) throw error;
    if (isMissing(error)) return false;
    throw new PackCheckError(`Could not check ${path}: ${describe(error)}`);
  }
}

export interface IPresentCheck {
  readonly path: string;
  readonly digest: IFileDigest;
}

/** `fileIsRight` for each item, with at most `limit` checks running at once. */
export async function checkPresent(
  items: readonly IPresentCheck[],
  limit: number = PRESENT_CHECKS_AT_ONCE,
  io: IDiskIo = nodeDiskIo,
): Promise<boolean[]> {
  const flags: boolean[] = new Array<boolean>(items.length).fill(false);
  await inPool(items, limit, async (item, i) => {
    flags[i] = await fileIsRight(item.path, item.digest, io);
  });
  return flags;
}

const TEMPORARY = /^\..+\.\d+\.\d+\.part$/;

/** `.<file>.<pid>.<n>.part` beside the target. */
export const temporaryName = (path: string, n: number): string =>
  join(dirname(path), `.${basename(path)}.${process.pid}.${n}.part`);

/** True for a name `temporaryName` makes, in any process. */
export const isTemporaryName = (name: string): boolean => TEMPORARY.test(name);

let writes = 0;

/** Write beside the target, then rename over it, so a reader never sees half a file. */
export async function writeAtomic(
  path: string,
  data: Uint8Array,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  writes += 1;
  const temporary = temporaryName(path, writes);
  try {
    await writeFile(temporary, data);
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
