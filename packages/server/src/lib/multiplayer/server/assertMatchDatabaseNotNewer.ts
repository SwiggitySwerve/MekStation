/**
 * Refuses a match database recording a `user_version` above the one this build
 * stamps. The store runs it before it opens the file for writing: an ordinary
 * open alone would fold a leftover write-ahead log into the file.
 */

import Database from 'better-sqlite3';
import fs from 'node:fs';

import { DatabaseNewerThanAppError } from '@/services/persistence/SQLiteService';

import { MATCH_STORE_SUPERSESSION_USER_VERSION } from './DurableMatchStore.supersede';

/** First bytes of every SQLite database file. */
const SQLITE_MAGIC = 'SQLite format 3\0';
/** Where the 100-byte file header keeps `user_version`, big-endian. */
const USER_VERSION_OFFSET = 60;

/**
 * The `user_version` in the file's header, read without SQLite so that no
 * `-wal` or `-shm` file appears. 0 for a missing file or one that is not a
 * SQLite database; opening it then answers as before.
 */
function headerUserVersion(dbPath: string): number {
  if (!fs.existsSync(dbPath)) return 0;
  const header = Buffer.alloc(100);
  const file = fs.openSync(dbPath, 'r');
  try {
    fs.readSync(file, header, 0, header.length, 0);
  } finally {
    fs.closeSync(file);
  }
  return header.toString('latin1', 0, SQLITE_MAGIC.length) === SQLITE_MAGIC
    ? header.readUInt32BE(USER_VERSION_OFFSET)
    : 0;
}

/**
 * The version SQLite reads through the write-ahead log, on a read-only
 * connection, which leaves the database file and the log as they are.
 */
function loggedUserVersion(dbPath: string): number {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db.pragma('user_version', { simple: true }) as number;
  } finally {
    db.close();
  }
}

export function assertMatchDatabaseNotNewer(dbPath: string): void {
  // A log with content may hold a newer version than the header does.
  const log = fs.statSync(`${dbPath}-wal`, { throwIfNoEntry: false });
  const version = log?.size
    ? loggedUserVersion(dbPath)
    : headerUserVersion(dbPath);
  if (version > MATCH_STORE_SUPERSESSION_USER_VERSION) {
    throw new DatabaseNewerThanAppError(
      version,
      MATCH_STORE_SUPERSESSION_USER_VERSION,
    );
  }
}
