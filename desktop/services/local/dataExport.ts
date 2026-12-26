import { randomBytes } from 'crypto';
import * as fs from 'fs/promises';
import { backup, DatabaseSync } from 'node:sqlite';
import * as path from 'path';

import type { IDesktopSettings } from '../../types/BaseTypes';

import { sqliteCode } from './pageDataFile';
import { ZipFile } from './zipFile';

export interface IExportDatabases {
  readonly main: string;
  readonly matches: string;
  /** Closed match databases that earlier versions of the app left behind. */
  readonly olderMatches: readonly string[];
}

export interface IExportSources {
  readonly appVersion: string;
  /** A file with what the page keeps in browser storage, as text. */
  readonly browserDataFile: string;
  readonly databases: IExportDatabases;
  readonly settings: IDesktopSettings;
  readonly userDataPath: string;
}

export interface IExportOptions {
  /** Set for the copy MekStation keeps itself before it replaces the data. */
  readonly ownBackup?: boolean;
  /** Battles that hide something and still run; the file gets none of them. */
  readonly hiddenMatches?: readonly string[];
}

export interface IExportSummary {
  readonly leftOut: readonly string[];
}

/**
 * Sign-in material, by table. It is removed from the exported copy only. The
 * rows around it stay where the table allows an empty value.
 */
const SECRETS: Readonly<Record<string, string>> = {
  vault_identities: `UPDATE vault_identities SET encrypted_private_key = '{}'`,
  vault_share_links: `UPDATE vault_share_links SET token = 'removed:' || id`,
  local_seat_credentials: 'DELETE FROM local_seat_credentials',
  solo_campaign_owners:
    'UPDATE solo_campaign_owners SET credential_hash = NULL',
  mp_device_signing_key: 'DELETE FROM mp_device_signing_key',
  mp_home_guests: 'DELETE FROM mp_home_guests',
  mp_home_devices: 'DELETE FROM mp_home_devices',
  mp_away_games: `UPDATE mp_away_games SET session = ''`,
};

const ALWAYS_LEFT_OUT = [
  'Private keys of vault identities and local seats',
  'Share link codes',
  'Campaign sign-ins',
  'The key this computer signs battle records with',
  'Keys of friends who joined your games over the home network',
  'Devices you allowed on the home network',
  'Your sign-ins to games on a friend’s computer',
  'Window position, folder locations and recent files',
];

/** Files in the data folder that belong to the app itself. */
export const APP_FILE = /^(desktop-settings|recent-files)-[0-9a-f]{32}\.json/;
export const SIDECAR = /-(wal|shm|journal)$/;

/** The replay library's folder, below the server's REPLAY_LIBRARY_ROOT. */
export const REPLAYS_DIR = 'simulation-reports';
/** In the library: the older recordings this computer already copied there. */
export const COPIED_REPLAYS_FILE = 'older-replays-copied.json';
/** The library's files an export holds, named from its folder with `/`. */
export const REPLAY_FILE =
  /^(replay-index\.json|([\w-]+\/){1,2}[\w-]+\.jsonl)$/;

/**
 * Writes everything of the player's to one zip file. The file appears under
 * `destination` only when it is complete, and an earlier file there survives
 * a failure.
 */
export async function exportUserData(
  sources: IExportSources,
  destination: string,
  { ownBackup = false, hiddenMatches = [] }: IExportOptions = {},
): Promise<IExportSummary> {
  const { databases, userDataPath } = sources;
  const target = path.resolve(destination);
  const own = [userDataPath, path.dirname(databases.main)];
  const inside = (dir: string) =>
    target.startsWith(path.resolve(dir) + path.sep);
  if (!ownBackup && own.some(inside)) {
    throw new Error("Choose a folder outside MekStation's own data folder.");
  }

  const staging = path.join(userDataPath, 'export-staging');
  const partial = `${target}.${randomBytes(4).toString('hex')}.part`;
  // A crash can leave the folder of an earlier export behind.
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(staging, { recursive: true, mode: 0o700 });
  try {
    const handle = await fs.open(partial, 'wx', 0o600);
    let summary: IExportSummary;
    try {
      summary = await writeExport(
        sources,
        staging,
        new ZipFile(handle),
        hiddenMatches,
      );
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(partial, target);
    return summary;
  } finally {
    await fs.rm(partial, { force: true });
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function writeExport(
  sources: IExportSources,
  staging: string,
  zip: ZipFile,
  hiddenMatches: readonly string[],
): Promise<IExportSummary> {
  const { databases } = sources;
  const leftOut = [...ALWAYS_LEFT_OUT];
  if (hiddenMatches.length > 0) {
    leftOut.push('Battles with hidden information that are not over yet');
  }
  const copy = path.join(staging, 'copy.db');

  for (const [name, source, holds] of [
    ['mekstation.db', databases.main, 'Campaigns, units and pilots'],
    ['multiplayer-matches.db', databases.matches, 'Multiplayer matches'],
  ] as const) {
    // The server creates each database on first use.
    if (!(await exists(source))) {
      leftOut.push(`${holds}: none saved yet`);
      continue;
    }
    try {
      await copyDatabase(source, copy, hiddenMatches);
    } catch (error) {
      console.error(`Could not export ${name}:`, error);
      if (!isDamaged(error)) throw error;
      throw new Error(
        `${holds} could not be read. The stored data may be damaged.`,
      );
    }
    await zip.addFile(`databases/${name}`, copy);
  }

  for (const [index, source] of databases.olderMatches.entries()) {
    try {
      await copyDatabase(
        await stageClosed(source, staging),
        copy,
        hiddenMatches,
      );
    } catch (error) {
      console.error(`Could not export ${source}:`, error);
      leftOut.push(`Older matches that could not be read: ${source}`);
      continue;
    }
    await zip.addFile(`databases/older-matches/${index + 1}.db`, copy);
  }

  const dataPath = path.join(sources.userDataPath, 'data');
  for (const file of await userFiles(dataPath)) {
    const name = path.relative(dataPath, file).split(path.sep).join('/');
    if (await isDatabase(file)) {
      if (file !== databases.main && file !== databases.matches) {
        leftOut.push(`Other database file: ${name}`);
      }
      continue;
    }
    await zip.addFile(`files/${name}`, file);
  }

  const library = path.join(sources.userDataPath, REPLAYS_DIR);
  for (const name of await replayFiles(library)) {
    await zip.addFile(`replays/${name}`, path.join(library, name));
  }

  const {
    dataDirectory: _dataDirectory,
    defaultSaveDirectory: _defaultSaveDirectory,
    windowBounds: _windowBounds,
    ...settings
  } = sources.settings;
  await zip.addText('settings.json', JSON.stringify(settings, null, 2));
  await zip.addFile('browser-data.json', sources.browserDataFile);
  await zip.addText(
    'export-info.json',
    JSON.stringify(
      {
        format: 'mekstation-export',
        formatVersion: 1,
        appVersion: sources.appVersion,
        exportedAt: new Date().toISOString(),
        leftOut,
      },
      null,
      2,
    ),
  );
  await zip.finish();
  return { leftOut };
}

/**
 * Gives an imported database back the sign-in material that exports leave out,
 * from the database it replaces, wherever both hold the same row, and keeps
 * this computer's own identity. Nothing else changes, and nothing is taken
 * from a row that belongs to something else. Safe to run again after a crash.
 */
export function carryOverSecrets(replaced: string, imported: string): void {
  const database = new DatabaseSync(imported, {
    enableForeignKeyConstraints: false,
  });
  try {
    database.prepare('ATTACH DATABASE ? AS before').run(replaced);
    const columns = (schema: string, table: string): string[] =>
      database
        .prepare('SELECT name FROM pragma_table_info(?, ?)')
        .all(table, schema)
        .map((row) => String(row.name));
    // The server creates this table at the first use of an identity.
    const identities = database
      .prepare(
        `SELECT sql FROM before.sqlite_master
         WHERE name = 'vault_identities'
           AND name NOT IN (SELECT name FROM main.sqlite_master)`,
      )
      .get();
    if (identities) database.exec(String(identities.sql));
    for (const [table, restore] of Object.entries(RESTORES)) {
      const shared = columns('before', table).filter((name) =>
        columns('main', table).includes(name),
      );
      if (shared.length > 0) database.exec(restore(shared.join(', ')));
    }
  } finally {
    database.close();
  }
}

/** The reverse of `SECRETS`, by table. */
const RESTORES: Readonly<Record<string, (columns: string) => string>> = {
  // This computer stays the player it was. Imported identities are only names.
  vault_identities: (columns) =>
    `BEGIN;
     UPDATE main.vault_identities SET encrypted_private_key = '{}', is_active = 0;
     INSERT OR REPLACE INTO main.vault_identities (${columns})
     SELECT ${columns} FROM before.vault_identities
     WHERE encrypted_private_key <> '{}' ORDER BY rowid;
     COMMIT`,
  vault_share_links: () =>
    `UPDATE main.vault_share_links AS n SET token = o.token
     FROM before.vault_share_links AS o
     WHERE o.id = n.id AND n.token = 'removed:' || n.id`,
  local_seat_credentials: (columns) =>
    `INSERT OR IGNORE INTO main.local_seat_credentials (${columns})
     SELECT ${columns} FROM before.local_seat_credentials`,
  solo_campaign_owners: () =>
    `UPDATE main.solo_campaign_owners AS n SET credential_hash = o.credential_hash
     FROM before.solo_campaign_owners AS o
     WHERE o.campaign_id = n.campaign_id AND o.instance_id = n.instance_id
       AND o.owner_id = n.owner_id AND n.credential_hash IS NULL`,
  mp_device_signing_key: (columns) =>
    `INSERT OR IGNORE INTO main.mp_device_signing_key (${columns})
     SELECT ${columns} FROM before.mp_device_signing_key`,
  mp_away_games: (columns) =>
    `INSERT OR REPLACE INTO main.mp_away_games (${columns})
     SELECT ${columns} FROM before.mp_away_games`,
  // Only for games the imported data holds.
  mp_home_guests: (columns) =>
    `INSERT OR IGNORE INTO main.mp_home_guests (${columns})
     SELECT ${columns} FROM before.mp_home_guests
     WHERE match_id IN (SELECT match_id FROM main.mp_matches)`,
};

/** Tables whose rows belong to this computer alone, whatever a file holds. */
export const LOCAL_DEVICES = ['mp_home_devices'];

export function holdsRows(file: string, tables: readonly string[]): boolean {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const present = db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
    );
    return tables.some(
      (table) =>
        present.get(table) &&
        db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get(),
    );
  } finally {
    db.close();
  }
}

/**
 * Replaces the rows of these tables in an imported database with the ones of
 * this computer, or with none. Safe to run again after a crash. It brings over
 * a missing table with its indexes. An altered file can also hold triggers that
 * write such rows. The app has none, so they are removed first.
 */
export function restoreLocalRows(
  replaced: string | null,
  imported: string,
  tables: readonly string[],
): void {
  const db = new DatabaseSync(imported, { enableForeignKeyConstraints: false });
  try {
    if (replaced) db.prepare('ATTACH DATABASE ? AS before').run(replaced);
    db.exec('BEGIN');
    for (const table of tables) {
      const triggers = db
        .prepare(
          `SELECT name FROM main.sqlite_master
           WHERE type = 'trigger' AND instr(lower(sql), ?)`,
        )
        .all(table);
      for (const { name } of triggers)
        db.exec(`DROP TRIGGER main."${String(name).replace(/"/g, '""')}"`);
    }
    for (const table of tables) {
      const present = db
        .prepare(
          "SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ? COLLATE NOCASE",
        )
        .get(table);
      if (present) db.exec(`DELETE FROM main.${table}`);
      if (!replaced) continue;
      const schema = db
        .prepare(
          `SELECT sql FROM before.sqlite_master
           WHERE tbl_name = ? AND type IN ('table', 'index') AND sql IS NOT NULL
           ORDER BY type = 'index'`,
        )
        .all(table);
      if (!schema.length) continue;
      if (!present) for (const row of schema) db.exec(String(row.sql));
      db.exec(`INSERT INTO main.${table} SELECT * FROM before.${table}`);
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

/**
 * Copies a database that may be open and in use, with SQLite's own backup so
 * the newest writes are included. Secrets and the hidden matches are removed
 * from the copy, which must then pass SQLite's integrity check.
 */
async function copyDatabase(
  source: string,
  target: string,
  hiddenMatches: readonly string[],
): Promise<void> {
  await fs.rm(target, { force: true });
  const original = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
  try {
    // All pages in one step: a write between steps would restart the copy.
    await backup(original, target, { rate: 0x7fffffff });
  } finally {
    original.close();
  }

  const copy = new DatabaseSync(target, { enableForeignKeyConstraints: false });
  try {
    // Before VACUUM, which rebuilds the file and can hide lost rows.
    assertIntact(copy);
    const hasTable = copy.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
    );
    for (const [table, removal] of Object.entries(SECRETS)) {
      if (hasTable.get(table)) copy.exec(removal);
    }
    if (hiddenMatches.length > 0) removeMatches(copy, hiddenMatches);
    // One self-contained file, without the bytes of deleted rows.
    copy.exec('PRAGMA journal_mode = DELETE');
    copy.exec('VACUUM');
    assertIntact(copy);
  } finally {
    copy.close();
  }
}

/** The columns that name a match: its own rows, its journal, its GM drafts. */
const MATCH_COLUMNS = ['match_id', 'stream_id', 'campaign_session_id'];

/**
 * Removes every row of these matches. The journal refuses deletions by
 * triggers, which are taken off for it and put back.
 */
function removeMatches(copy: DatabaseSync, matchIds: readonly string[]): void {
  const triggers = copy
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'")
    .all();
  for (const { name } of triggers) copy.exec(`DROP TRIGGER "${name}"`);
  const columns = copy
    .prepare(
      `SELECT t.name AS name, c.name AS key
         FROM sqlite_master AS t, pragma_table_info(t.name) AS c
        WHERE t.type = 'table'`,
    )
    .all();
  const ids = JSON.stringify(matchIds);
  for (const { name, key } of columns) {
    if (!MATCH_COLUMNS.includes(String(key))) continue;
    copy
      .prepare(
        `DELETE FROM "${name}" WHERE "${key}" IN (SELECT value FROM json_each(?))`,
      )
      .run(ids);
  }
  // These name only the event they belong to.
  for (const table of ['event_journal_entity_refs', 'event_journal_causations'])
    if (columns.some(({ name }) => name === table))
      copy.exec(
        `DELETE FROM ${table} WHERE event_id NOT IN (SELECT event_id FROM event_journal_events)`,
      );
  for (const { sql } of triggers) copy.exec(String(sql));
}

class DamagedError extends Error {}

/** SQLite's own numbers for a damaged file and for one that is no database. */
const SQLITE_DAMAGED: readonly (number | null)[] = [11, 26];

function isDamaged(error: unknown): boolean {
  return (
    error instanceof DamagedError || SQLITE_DAMAGED.includes(sqliteCode(error))
  );
}

export function assertIntact(database: DatabaseSync): void {
  const [result] = database.prepare('PRAGMA integrity_check').all();
  if (result?.integrity_check !== 'ok') {
    throw new DamagedError(
      `it is damaged (${String(result?.integrity_check)})`,
    );
  }
}

/** Copies a closed database first: even reading one can touch its folder. */
async function stageClosed(source: string, staging: string): Promise<string> {
  const staged = path.join(staging, 'closed.db');
  await fs.rm(`${staged}-shm`, { force: true });
  await fs.rm(`${staged}-wal`, { force: true });
  await fs.copyFile(source, staged);
  if (await exists(`${source}-wal`)) {
    await fs.copyFile(`${source}-wal`, `${staged}-wal`);
  }
  return staged;
}

/** Regular files in the data folder that the player could miss. */
async function userFiles(dataPath: string): Promise<string[]> {
  const entries = await fs.readdir(dataPath, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => {
      const name = path.relative(dataPath, file);
      return (
        !name.startsWith(`.metadata${path.sep}`) &&
        !APP_FILE.test(name) &&
        !SIDECAR.test(name)
      );
    })
    .sort();
}

/** The recordings and the index of a replay library; none without a folder. */
export async function replayFiles(library: string): Promise<string[]> {
  if (!(await exists(library))) return [];
  return (await fs.readdir(library, { recursive: true }))
    .map((name) => name.split(path.sep).join('/'))
    .filter((name) => REPLAY_FILE.test(name))
    .sort();
}

async function isDatabase(file: string): Promise<boolean> {
  const handle = await fs.open(file, 'r');
  try {
    const { buffer } = await handle.read(Buffer.alloc(16), 0, 16, 0);
    return buffer.toString('latin1') === 'SQLite format 3\0';
  } finally {
    await handle.close();
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
