/**
 * The way back from `dataExport.ts`. An export is untrusted input: it is
 * unpacked into a staging folder, laid out like the data folder, and every
 * part is checked there. Nothing of the player's is touched here; `dataSwap.ts`
 * puts the staged files in place.
 */
import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';
import * as path from 'path';

import {
  APP_FILE,
  assertIntact,
  REPLAY_FILE,
  REPLAYS_DIR,
  replayFiles,
  SECRET_TABLES,
  SIDECAR,
} from './dataExport';
import {
  DAMAGED_ZIP,
  extractZipEntry,
  IZipEntry,
  readZipEntries,
} from './zipFile';

/** Where an export's databases go, relative to the app's user data folder. */
export const MAIN_DB = path.join('data', 'mekstation.db');
export const MATCHES_DB = path.join('matches', 'multiplayer-matches.db');
export const OLDER_MATCHES = /^pre-update-matches(-\d+)?$/;

export interface IStoredCounts {
  readonly customUnits: number;
  readonly campaigns: number;
  readonly pilots: number;
  readonly forces: number;
  readonly encounters: number;
  readonly matches: number;
  readonly replays: number;
}

export interface IDatabaseVersions {
  /** Highest migration the main database records; 0 without one. */
  readonly main: number;
  /** Highest `user_version` of the match databases; 0 without one. */
  readonly matches: number;
}

export interface IStagedImport {
  readonly appVersion: string;
  readonly exportedAt: string;
  /** Bytes of the browser storage in the export; the page checks them. */
  readonly browserDataSize: number;
  readonly counts: IStoredCounts;
}

export interface IStageImportOptions {
  /** Says why databases of these versions cannot be opened, or null. */
  readonly versionRefusal: (
    versions: IDatabaseVersions,
  ) => Promise<string | null>;
  /** Free bytes on the disk that holds `staging`. */
  readonly freeBytes?: (staging: string) => Promise<number>;
}

/** Names inside `staging`. */
export const STAGED_FILES = 'new';
export const STAGED_SETTINGS = 'settings.json';
export const STAGED_BROWSER_DATA = 'browser-data.json';
const STAGED_INFO = 'export-info.json';

const TEXT_ENTRIES = [STAGED_INFO, STAGED_BROWSER_DATA, STAGED_SETTINGS];

/**
 * Unpacks an export into `staging` and checks it. On any refusal the staging
 * folder is removed and the error says why in words for the player.
 */
export async function stageImport(
  zip: string,
  staging: string,
  { versionRefusal, freeBytes = diskFree }: IStageImportOptions,
): Promise<IStagedImport> {
  await fs.rm(staging, { recursive: true, force: true });
  // Both folders are replaced even when the export holds nothing for them.
  for (const file of [MAIN_DB, MATCHES_DB])
    await fs.mkdir(path.dirname(path.join(staging, STAGED_FILES, file)), {
      recursive: true,
      mode: 0o700,
    });
  try {
    const entries = await readZipEntries(zip);
    const targets = plannedTargets(entries);
    const needed = entries.reduce((sum, entry) => sum + entry.size, 0);
    const free = await freeBytes(staging);
    if (needed > free) {
      throw new Error(
        `There is not enough free disk space. The export unpacks to ${megabytes(needed)} and ${megabytes(free)} are free.`,
      );
    }
    for (const [entry, target] of targets) {
      const file = path.join(staging, target);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await extractZipEntry(zip, entry, file);
    }

    const info = await readJson(path.join(staging, STAGED_INFO));
    if (info.format !== 'mekstation-export') throw new Error(DAMAGED_ZIP);
    if (info.formatVersion !== 1) {
      throw new Error(
        'This export was made by a newer version of MekStation. Update MekStation to import it.',
      );
    }
    await readJson(path.join(staging, STAGED_SETTINGS));

    const files = path.join(staging, STAGED_FILES);
    const databases: string[] = [];
    for (const [, target] of targets) {
      const file = path.join(staging, target);
      if (file.endsWith('.db') && !isUserFile(files, file)) {
        checkDatabase(file);
        databases.push(file);
      } else if (isUserFile(files, file) && (await isDatabase(file))) {
        throw new Error(DAMAGED_ZIP);
      }
    }
    const refusal = await versionRefusal(await databaseVersions(files));
    if (refusal) throw new Error(refusal);
    // After the version, so that a newer app's file is not called damaged.
    for (const file of databases) {
      assertOwnDefinitions(file);
      removeDeviceGrants(file);
    }

    return {
      appVersion: String(info.appVersion),
      exportedAt: String(info.exportedAt),
      browserDataSize: (await fs.stat(path.join(staging, STAGED_BROWSER_DATA)))
        .size,
      counts: await countStored(files),
    };
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Where each entry is unpacked to, relative to the staging folder. Only the
 * names an export writes are accepted, so none can leave that folder or take
 * the place of a database or of one of the app's own files.
 */
function plannedTargets(
  entries: readonly IZipEntry[],
): ReadonlyMap<IZipEntry, string> {
  const targets = new Map<IZipEntry, string>();
  const taken = new Set<string>();
  for (const entry of entries) {
    const target = targetFor(entry.name);
    const key = target?.toLowerCase();
    if (!target || !key || taken.has(key)) {
      throw new Error(
        `The file holds "${entry.name}", which a MekStation export never does.`,
      );
    }
    taken.add(key);
    targets.set(entry, target);
  }
  for (const name of TEXT_ENTRIES) {
    if (!taken.has(name)) throw new Error(DAMAGED_ZIP);
  }
  return targets;
}

function targetFor(name: string): string | null {
  if (TEXT_ENTRIES.includes(name)) return name;
  if (name === 'databases/mekstation.db') {
    return path.join(STAGED_FILES, MAIN_DB);
  }
  if (name === 'databases/multiplayer-matches.db') {
    return path.join(STAGED_FILES, MATCHES_DB);
  }
  const older = /^databases\/older-matches\/([1-9]\d{0,5})\.db$/.exec(name);
  if (older) {
    return path.join(
      STAGED_FILES,
      `pre-update-matches-${older[1]}`,
      'multiplayer-matches.db',
    );
  }
  const [area, ...parts] = name.split('/');
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first || !last) return null;
  // No empty, dot or dot-dot part, and nothing a file system reads otherwise
  // (a drive or stream, a trailing dot or space, a Windows device name).
  const unsafe = (part: string): boolean =>
    part === '' ||
    /[\\:\x00-\x1f]|[. ]$/.test(part) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part);
  const relative = parts.join('/');
  if (area === 'replays' && REPLAY_FILE.test(relative)) {
    return parts.some(unsafe)
      ? null
      : path.join(STAGED_FILES, REPLAYS_DIR, ...parts);
  }
  if (
    area !== 'files' ||
    parts.some(unsafe) ||
    first.toLowerCase() === '.metadata' ||
    APP_FILE.test(relative.toLowerCase()) ||
    SIDECAR.test(last.toLowerCase()) ||
    /^mekstation\.db$/i.test(relative)
  ) {
    return null;
  }
  return path.join(STAGED_FILES, 'data', ...parts);
}

/** A file of the player's in the data folder, as opposed to a database. */
function isUserFile(files: string, file: string): boolean {
  const relative = path.relative(files, file);
  return relative.startsWith(`data${path.sep}`) && relative !== MAIN_DB;
}

function checkDatabase(file: string): void {
  let database: DatabaseSync | null = null;
  try {
    database = new DatabaseSync(file, { readOnly: true });
    assertIntact(database);
  } catch {
    throw new Error(ALTERED);
  } finally {
    database?.close();
  }
}

/** One text for all, because details could repeat what the file or a key says. */
const ALTERED = 'This file was changed or is damaged. Nothing was imported.';

/**
 * Tables that must be the app's own to the letter, by the start of their names:
 * the database that holds them, and the SHA-256 of all their entries in its
 * `sqlite_master`, for every version the app has written. Any other database
 * may not name them. A change to such a table adds a digest and keeps the old.
 *
 * A new column needs one step more: `restoreLocalRows` copies every column of
 * this computer, so an export from before the change fails on a computer with
 * seats or remembered devices. Bring the staged tables up to date first. Do not copy only the columns
 * both sides have: that would drop what this computer keeps in the new one.
 */
const OWN_DEFINITIONS: Readonly<
  Record<string, { database: string; digests: readonly string[] }>
> = {
  // Migration 33, in `SQLiteService.localSeatCredentials.migration.ts`.
  local_seat_credential: {
    database: MAIN_DB,
    digests: [
      '8d5f23314e99a59a2bc6cf8fabb80cf0187e7792b4d3cd89a1926bfc650abee7',
    ],
  },
  // `DEVICE_SCHEMA` in `homeDeviceBook.ts`. Older match databases may hold it.
  mp_home_devices: {
    database: MATCHES_DB,
    digests: [
      '14dd29ce724bcf60986b6c34e8f6806f14ed3e28a3763060c3d7b32c38867695',
    ],
  },
};

/** The app's own trigger `revoke_deleted_solo_owner` names this table. */
const WITH_TRIGGER = 'solo_campaign_owners';

/**
 * Refuses a database whose seat or device tables are not the app's own, or with a
 * view or trigger that names another table with sign-in data. Emptying such a table
 * would not make it safe. What this does not catch is in `docs/OPEN-WORK.md`.
 */
function assertOwnDefinitions(file: string): void {
  try {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      const entries = database
        .prepare(
          `SELECT json_array(type, name, tbl_name, CAST(sql AS TEXT)) AS entry
             FROM sqlite_master`,
        )
        .all()
        .map((row) => String(row.entry))
        .sort();
      // SQLite ignores the case of names, and `type` says nothing reliable.
      const naming = (table: string) =>
        entries.filter((entry) => entry.toLowerCase().includes(table));
      for (const [table, own] of Object.entries(OWN_DEFINITIONS)) {
        // Older match databases have the same file name in another folder.
        const digests =
          path.basename(own.database) === path.basename(file)
            ? own.digests
            : [];
        const found = naming(table);
        const digest = createHash('sha256')
          .update(found.join('\n'))
          .digest('hex');
        if (found.length > 0 && !digests.includes(digest)) {
          throw new Error(table);
        }
      }
      for (const table of SECRET_TABLES) {
        if (table === WITH_TRIGGER) continue;
        for (const entry of naming(table)) {
          const sql = (JSON.parse(entry) as (string | null)[])[3];
          // Without a text it is the index SQLite makes for a key.
          if (sql && !/^CREATE (TABLE|INDEX|UNIQUE INDEX) /.test(sql)) {
            throw new Error(table);
          }
        }
      }
    } finally {
      database.close();
    }
  } catch {
    throw new Error(ALTERED);
  }
}

/**
 * A device is allowed by one host, so no import may bring one. An app that did
 * not know the table left its rows in the export. They are removed from the
 * unpacked copy, older match databases included; the export is not changed.
 */
function removeDeviceGrants(file: string): void {
  const database = new DatabaseSync(file);
  try {
    const devices = database
      .prepare("SELECT 1 FROM sqlite_master WHERE name = 'mp_home_devices'")
      .get();
    if (devices)
      database.exec('PRAGMA secure_delete = ON; DELETE FROM mp_home_devices');
  } finally {
    database.close();
  }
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

async function readJson(file: string): Promise<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    if (value && typeof value === 'object') {
      return value as Record<string, unknown>;
    }
  } catch {
    // Reported below in the player's words.
  }
  throw new Error(DAMAGED_ZIP);
}

/** Reads one number from a database, or 0 without the file or the table. */
function readNumber(file: string, table: string | null, sql: string): number {
  let database: DatabaseSync;
  try {
    database = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
  } catch {
    return 0;
  }
  try {
    const hasTable =
      table === null ||
      database
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(table);
    if (!hasTable) return 0;
    return Number(Object.values(database.prepare(sql).get() ?? {})[0] ?? 0);
  } finally {
    database.close();
  }
}

/** Every match database under a data root: the current one and older ones. */
async function matchDatabases(root: string): Promise<string[]> {
  const older = (await fs.readdir(root).catch(() => []))
    .filter((name) => OLDER_MATCHES.test(name))
    .map((name) => path.join(root, name, 'multiplayer-matches.db'));
  return [path.join(root, MATCHES_DB), ...older];
}

async function databaseVersions(root: string): Promise<IDatabaseVersions> {
  return {
    main: readNumber(
      path.join(root, MAIN_DB),
      'migrations',
      'SELECT MAX(version) FROM migrations',
    ),
    matches: Math.max(
      0,
      ...(await matchDatabases(root)).map((file) =>
        readNumber(file, null, 'PRAGMA user_version'),
      ),
    ),
  };
}

/** What a data folder (or a staged one) holds, for the player to compare. */
export async function countStored(root: string): Promise<IStoredCounts> {
  const count = (file: string, table: string) =>
    readNumber(file, table, `SELECT COUNT(*) FROM ${table}`);
  const main = path.join(root, MAIN_DB);
  return {
    customUnits: count(main, 'custom_units'),
    campaigns: count(main, 'campaigns'),
    pilots: count(main, 'pilots'),
    forces: count(main, 'forces'),
    encounters: count(main, 'encounters'),
    matches: (await matchDatabases(root)).reduce(
      (sum, file) => sum + count(file, 'mp_matches'),
      0,
    ),
    replays: (await replayFiles(path.join(root, REPLAYS_DIR))).filter((name) =>
      name.endsWith('.jsonl'),
    ).length,
  };
}

/**
 * Refuses while the disk has no room for the page data of a checked import,
 * which the browser storage takes up a second time.
 */
export async function assertRoomForPageData(
  staging: string,
  freeBytes: (folder: string) => Promise<number> = diskFree,
): Promise<void> {
  const { size } = await fs.stat(path.join(staging, STAGED_BROWSER_DATA));
  const free = await freeBytes(staging);
  if (size <= free) return;
  throw new Error(
    `There is not enough free disk space. The import takes another ${megabytes(size)} and ${megabytes(free)} are free.`,
  );
}

async function diskFree(folder: string): Promise<number> {
  const { bavail, bsize } = await fs.statfs(folder);
  return bavail * bsize;
}

function megabytes(bytes: number): string {
  return `${Math.ceil(bytes / 1_000_000)} MB`;
}
