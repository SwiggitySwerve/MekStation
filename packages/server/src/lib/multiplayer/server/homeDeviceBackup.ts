/** Back up the two live databases before the first device is remembered. */

import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  digestFile,
  finishStandaloneDatabase,
  fsyncDir,
  fsyncFile,
  publishDirectory,
} from '@/services/persistence/cutover/sqlite/sqliteCopyFiles';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

const JOURNAL = 'mekstation.db';
const BATTLES = 'multiplayer-matches.db';

export interface IHomeDeviceBackup {
  readonly main: Database.Database;
  readonly mainVersion: string;
  readonly matchVersion: string;
  readonly directory: string;
  readonly hashes: string;
}

// data_version sees commits by other connections. On the same handle,
// total_changes sees row writes and the header fields cover schema updates.
function version(db: Database.Database): string {
  return [
    db.pragma('data_version', { simple: true }),
    db.prepare('SELECT total_changes()').pluck().get(),
    db.pragma('schema_version', { simple: true }),
    db.pragma('user_version', { simple: true }),
    db.pragma('application_id', { simple: true }),
  ].join(':');
}

async function hashes(directory: string): Promise<string> {
  const journal = await digestFile(path.join(directory, JOURNAL));
  const battles = await digestFile(path.join(directory, BATTLES));
  return journal.sha256 + ':' + battles.sha256;
}

async function intact(pair: IHomeDeviceBackup): Promise<boolean> {
  try {
    if (!(await lstat(pair.directory)).isDirectory()) return false;
    const entries = await readdir(pair.directory, { withFileTypes: true });
    // Neither a sidecar nor a replacement file belongs to the verified pair.
    if (entries.length !== 2 || !entries.every((entry) => entry.isFile()))
      return false;
    return (await hashes(pair.directory)) === pair.hashes;
  } catch {
    // An unreadable or missing pair cannot authorize the schema change.
    return false;
  }
}

async function snapshot(
  source: Database.Database,
  file: string,
): Promise<void> {
  // SQLite's online backup includes committed writes still in the WAL.
  await source.backup(file, { progress: () => 0x7fffffff });
  const copy = new Database(file, { fileMustExist: true });
  try {
    finishStandaloneDatabase(copy, 'Home device backup');
    if (copy.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new Error('The home device backup failed its integrity check.');
    }
  } finally {
    copy.close();
  }
  await fsyncFile(file);
}

/** Publish both verified copies together, beside the match database. */
export async function backupBeforeHomeDevices(
  matches: Database.Database,
  pending?: IHomeDeviceBackup,
): Promise<IHomeDeviceBackup | undefined> {
  if (matches.memory) return;
  const main = getSQLiteService().getDatabase();
  if (main.memory || main.name === matches.name) {
    throw new Error('Both database files are needed to remember a device.');
  }
  // Only this book's own published pair can survive a failed CREATE TABLE.
  // Check the live versions after reading the copies in case play continued.
  if (
    pending?.main === main &&
    (await intact(pending)) &&
    pending.mainVersion === version(main) &&
    pending.matchVersion === version(matches)
  )
    return pending;
  const parent = path.dirname(matches.name);
  const name = 'before-home-devices-' + randomUUID();
  const directory = path.join(parent, name);
  const partial = path.join(parent, '.' + name + '.partial');
  await mkdir(partial, { mode: 0o700 });
  try {
    // Pin both WAL snapshots in this turn of the server. The live handles
    // can keep writing while SQLite copies the files on separate readers.
    const mainVersion = version(main);
    const matchVersion = version(matches);
    const journal = new Database(main.name, { readonly: true });
    let battles: Database.Database | undefined;
    try {
      battles = new Database(matches.name, { readonly: true });
      for (const reader of [journal, battles]) {
        reader.exec('BEGIN; SELECT 1 FROM sqlite_master LIMIT 1');
      }
      await snapshot(journal, path.join(partial, JOURNAL));
      await snapshot(battles, path.join(partial, BATTLES));
    } finally {
      battles?.close();
      journal.close();
    }
    const verified = await hashes(partial);
    await fsyncDir(partial);
    await publishDirectory(partial, directory, 'Home device backup');
    return {
      main,
      mainVersion,
      matchVersion,
      directory,
      hashes: verified,
    };
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
}
