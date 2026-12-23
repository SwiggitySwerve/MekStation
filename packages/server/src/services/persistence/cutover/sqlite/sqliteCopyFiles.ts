/**
 * File helpers for the copy boundary: hashing, durable exclusive copies,
 * source fingerprints and atomic publication of a finished directory.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { createHash, randomBytes } from 'node:crypto';
import { type BigIntStats, constants, createReadStream } from 'node:fs';
import {
  copyFile,
  mkdir,
  open,
  readdir,
  rename,
  rmdir,
  stat,
} from 'node:fs/promises';
import path from 'node:path';

import { SqliteOriginalRole } from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
import {
  SqliteCopyError,
  SqliteCopyErrorCode,
} from '@/services/persistence/cutover/sqlite/sqliteCopyErrors';

import { checkCopyFileWithSidecars } from './sqliteCopyPaths';

export interface IFileDigest {
  readonly bytes: number;
  readonly sha256: string;
}

export interface ISourceFile {
  readonly role: SqliteOriginalRole;
  readonly path: string;
}

/** SQLite's sidecar suffixes. `-shm` is retained but never trusted. */
export const SIDECARS: ReadonlyArray<readonly [SqliteOriginalRole, string]> = [
  [SqliteOriginalRole.Main, ''],
  [SqliteOriginalRole.Wal, '-wal'],
  [SqliteOriginalRole.Shm, '-shm'],
  [SqliteOriginalRole.Journal, '-journal'],
];

const NON_MAIN_SIDECARS = SIDECARS.filter(([, suffix]) => suffix.length > 0);
const NON_MAIN_SUFFIXES = NON_MAIN_SIDECARS.map(([, suffix]) => suffix);

/** Backup snapshots and closed working copies must stand alone. Opening
 * SQLite with an unverified journal alongside the file can change the
 * recovered contents before the application even starts reading rows. */
export function checkStandaloneDatabase(file: string): BigIntStats {
  const { mainStat, sidecars } = checkCopyFileWithSidecars(
    file,
    NON_MAIN_SUFFIXES,
    false,
  );
  for (const sidecar of sidecars) {
    if (sidecar.stat) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.RefusedPath,
        'Unexpected SQLite sidecar on a standalone copy.',
      );
    }
  }
  return mainStat!;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function digestFile(p: string): Promise<IFileDigest> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(p)) {
    const buffer = chunk as Uint8Array;
    bytes += buffer.byteLength;
    hash.update(buffer);
  }
  return { bytes, sha256: hash.digest('hex') };
}

export async function fsyncFile(p: string): Promise<void> {
  const handle = await open(p, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Best effort: Windows refuses to open directories for sync. */
export async function fsyncDir(p: string): Promise<void> {
  try {
    const handle = await open(p, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Directory sync is unavailable on this platform.
  }
}

/** Copies without overwriting, syncs, and returns the copy's digest. */
export async function copyDurable(
  from: string,
  to: string,
): Promise<IFileDigest> {
  await mkdir(path.dirname(to), { recursive: true });
  await copyFile(from, to, constants.COPYFILE_EXCL);
  await fsyncFile(to);
  return digestFile(to);
}

export async function sourceFiles(mainPath: string): Promise<ISourceFile[]> {
  const { mainStat, sidecars } = checkCopyFileWithSidecars(
    mainPath,
    NON_MAIN_SUFFIXES,
    true,
  );
  const found: ISourceFile[] = [];
  if (mainStat) {
    found.push({ role: SqliteOriginalRole.Main, path: mainPath });
  }
  for (let i = 0; i < NON_MAIN_SIDECARS.length; i += 1) {
    if (sidecars[i].stat) {
      found.push({ role: NON_MAIN_SIDECARS[i][0], path: sidecars[i].path });
    }
  }
  return found;
}

/**
 * Digests of the files that carry committed content. `-shm` is excluded:
 * readers update it, and SQLite rebuilds it from the WAL.
 */
export async function contentFingerprint(mainPath: string): Promise<string> {
  const parts: string[] = [];
  for (const file of await sourceFiles(mainPath)) {
    if (file.role === SqliteOriginalRole.Shm) continue;
    const digest = await digestFile(file.path);
    parts.push(`${file.role}:${digest.bytes}:${digest.sha256}`);
  }
  return parts.join('|');
}

export function partialSibling(target: string, kind: string): string {
  const suffix = randomBytes(6).toString('hex');
  return path.join(
    path.dirname(target),
    `.${path.basename(target)}.${kind}-partial-${suffix}`,
  );
}

/** Refuses a target that exists with content; an empty directory is fine. */
export async function assertEmptyOrMissing(
  dir: string,
  role: string,
): Promise<void> {
  if (!(await exists(dir))) return;
  const entries = await readdir(dir);
  if (entries.length > 0) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.TargetNotEmpty,
      `${role} already exists and is not empty: ${dir}`,
    );
  }
}

/** Renames a finished sibling directory onto an absent or empty target. */
export async function publishDirectory(
  partial: string,
  target: string,
  role: string,
): Promise<void> {
  await assertEmptyOrMissing(target, role);
  if (await exists(target)) await rmdir(target);
  await rename(partial, target);
  await fsyncDir(path.dirname(target));
}

/** Leave no outstanding WAL frames for a later, read-only verifier. */
export function finishStandaloneDatabase(
  db: Database.Database,
  label: string,
): void {
  db.pragma('wal_checkpoint(TRUNCATE)');
  const mode = db.pragma('journal_mode = DELETE', { simple: true });
  if (mode !== 'delete') {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.IntegrityFailed,
      `${label}: snapshot stayed in ${String(mode)} journal mode`,
    );
  }
}
