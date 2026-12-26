/** Back up the two live databases before the first device is remembered. */

import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  finishStandaloneDatabase,
  fsyncDir,
  fsyncFile,
  publishDirectory,
} from '@/services/persistence/cutover/sqlite/sqliteCopyFiles';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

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
): Promise<void> {
  if (matches.memory) return;
  const main = getSQLiteService().getDatabase();
  if (main.memory || main.name === matches.name) {
    throw new Error('Both database files are needed to remember a device.');
  }
  const parent = path.dirname(matches.name);
  const name = 'before-home-devices-' + randomUUID();
  const partial = path.join(parent, '.' + name + '.partial');
  await mkdir(partial, { mode: 0o700 });
  try {
    // Pin both WAL snapshots in this turn of the server. The live handles
    // can keep writing while SQLite copies the files on separate readers.
    const journal = new Database(main.name, { readonly: true });
    let battles: Database.Database | undefined;
    try {
      battles = new Database(matches.name, { readonly: true });
      for (const reader of [journal, battles]) {
        reader.exec('BEGIN; SELECT 1 FROM sqlite_master LIMIT 1');
      }
      await snapshot(journal, path.join(partial, 'mekstation.db'));
      await snapshot(battles, path.join(partial, 'multiplayer-matches.db'));
    } finally {
      battles?.close();
      journal.close();
    }
    await fsyncDir(partial);
    await publishDirectory(
      partial,
      path.join(parent, name),
      'Home device backup',
    );
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
}
