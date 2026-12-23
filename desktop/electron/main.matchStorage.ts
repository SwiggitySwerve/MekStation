import * as fs from 'fs/promises';
import * as path from 'path';

/** The multiplayer match database; the server's own default file name. */
export const MATCH_DB_FILE = 'multiplayer-matches.db';

/**
 * The match database has its own folder in userData. BackupService archives
 * and restores `data` while the server runs, which corrupts an open database.
 */
export const MATCHES_DIR = 'matches';

/**
 * Folder in userData where the Windows installer puts matches it copied out of
 * the install folder before removing the old version. Keep in step with
 * installer/preserve-matches.nsh, which adds -1, -2... to earlier copies.
 */
export const RESCUED_MATCHES_DIR = 'pre-update-matches';

/** Lists the older databases that were adopted or already reported. */
const HANDLED_FILE = 'older-matches-handled.json';
const SIDECARS = ['-wal', '-shm'] as const;
const STAGED = '.tmp';

export interface IMatchStorage {
  /** The database the server should open. */
  readonly databasePath: string;
  /** Folders with older matches the player has not been told about yet. */
  readonly olderMatches: readonly string[];
}

/**
 * Finds the match database for this run and adopts matches that an earlier
 * version saved. When there is no current database, the first saved one is
 * copied into place. An existing one is never touched, even when it holds
 * no matches yet. Saved ones that were not adopted are returned once, in
 * `olderMatches`. If the copy fails, the server opens the saved database itself,
 * so the matches stay available and the next launch tries again. Call it only while no server runs.
 */
export async function prepareMatchStorage(
  userDataPath: string,
  installedDataDir: string,
): Promise<IMatchStorage> {
  const matchesDir = path.join(userDataPath, MATCHES_DIR);
  const current = path.join(matchesDir, MATCH_DB_FILE);
  await fs.mkdir(matchesDir, { recursive: true });

  const saved: string[] = [];
  for (const dir of await savedMatchDirs(userDataPath, installedDataDir)) {
    if (await fileStamp(path.join(dir, MATCH_DB_FILE))) saved.push(dir);
  }
  if (saved.length === 0) return { databasePath: current, olderMatches: [] };

  let used: string | null = null;
  let databasePath = current;
  if (!(await fileStamp(current))) {
    used = saved[0];
    const source = path.join(used, MATCH_DB_FILE);
    try {
      await copyDatabase(source, current);
      console.log(`Copied saved matches from ${source} to ${current}`);
    } catch (error) {
      console.error(`Could not copy saved matches; using ${source}:`, error);
      databasePath = source;
    }
  }
  const olderMatches = await takeUnreported(
    path.join(matchesDir, HANDLED_FILE),
    saved,
    used,
  );
  return { databasePath, olderMatches };
}

/** Folders that can hold matches of earlier versions, best candidate first. */
async function savedMatchDirs(
  userDataPath: string,
  installedDataDir: string,
): Promise<string[]> {
  const number = (name: string): number =>
    name.startsWith(`${RESCUED_MATCHES_DIR}-`)
      ? Number(name.slice(RESCUED_MATCHES_DIR.length + 1))
      : NaN;
  const earlier = (await fs.readdir(userDataPath))
    .filter((name) => number(name) > 0)
    .sort((a, b) => number(b) - number(a))
    .map((name) => path.join(userDataPath, name));
  return [
    path.join(userDataPath, RESCUED_MATCHES_DIR),
    installedDataDir,
    ...earlier,
  ];
}

/**
 * Returns the saved folders not handled before, except the used one, and
 * records them all. Databases are recognised by size and time, which survive
 * the installer's copying and renaming. A failure is only logged: it must not
 * keep the app from starting.
 */
async function takeUnreported(
  handledFile: string,
  saved: readonly string[],
  used: string | null,
): Promise<string[]> {
  const fresh: string[] = [];
  try {
    const handled = await readHandled(handledFile);
    const known = handled.size;
    // The used one first: another folder can hold a copy of the same matches.
    if (used) handled.add(await databaseStamp(used));
    for (const dir of saved) {
      const stamp = await databaseStamp(dir);
      if (handled.has(stamp)) continue;
      handled.add(stamp);
      fresh.push(dir);
    }
    if (handled.size > known) {
      await fs.writeFile(handledFile, JSON.stringify([...handled]));
    }
  } catch (error) {
    console.error('Could not record older matches:', error);
  }
  return fresh;
}

async function readHandled(handledFile: string): Promise<Set<string>> {
  try {
    const entries: unknown = JSON.parse(await fs.readFile(handledFile, 'utf8'));
    return new Set(Array.isArray(entries) ? entries.map(String) : []);
  } catch {
    return new Set();
  }
}

async function databaseStamp(dir: string): Promise<string> {
  const database = path.join(dir, MATCH_DB_FILE);
  return `${await fileStamp(database)} ${await fileStamp(`${database}-wal`)}`;
}

/**
 * Copies a closed SQLite database with its sidecars. Every file is staged and
 * flushed first; the main file is renamed into place last, so an interrupted
 * copy leaves no target database and is redone from the start.
 */
async function copyDatabase(source: string, target: string): Promise<void> {
  const suffixes = [...SIDECARS, ''];
  const stamps = () =>
    Promise.all(suffixes.map((suffix) => fileStamp(source + suffix)));
  try {
    const before = await stamps();
    for (const [index, suffix] of suffixes.entries()) {
      if (!before[index]) continue;
      const staged = target + suffix + STAGED;
      await fs.copyFile(source + suffix, staged);
      const handle = await fs.open(staged, 'r+');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    if ((await stamps()).join() !== before.join()) {
      throw new Error(`${source} changed while it was being copied`);
    }
    for (const [index, suffix] of suffixes.entries()) {
      // A sidecar without its database is a leftover; SQLite could replay a
      // stale -wal into the adopted file.
      if (before[index]) {
        await fs.rename(target + suffix + STAGED, target + suffix);
      } else {
        await fs.rm(target + suffix, { force: true });
      }
    }
  } finally {
    for (const suffix of suffixes) {
      await fs.rm(target + suffix + STAGED, { force: true });
    }
  }
}

/** Size and modification time, or null when the file does not exist. */
async function fileStamp(filePath: string): Promise<string | null> {
  try {
    const { size, mtimeMs } = await fs.stat(filePath);
    return `${size}@${mtimeMs}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
