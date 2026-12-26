/**
 * Puts a staged import in place of the player's data, and takes it out again.
 * A journal file records the step reached, so a crash at any point leaves a
 * state the next start can finish or undo. Only renames move data, and the
 * replaced files are kept. Call `swapIn` and `swapBack` only while no database
 * is open.
 */
import * as fs from 'fs/promises';
import * as path from 'path';

import {
  APP_FILE,
  carryOverSecrets,
  COPIED_REPLAYS_FILE,
  holdsRows,
  LOCAL_DEVICES,
  LOCAL_SEATS,
  REPLAYS_DIR,
  restoreLocalRows,
} from './dataExport';
import { MAIN_DB, MATCHES_DB, OLDER_MATCHES, STAGED_FILES } from './dataImport';
import { takeOwnership } from './soloOwnership';

export const STAGING_DIR = 'import-staging';
/** In the staging folder: sign-ins for the solo campaigns this import took. */
export const SOLO_SIGN_INS = 'solo-sign-ins.json';
const JOURNAL = 'import-journal.json';

/**
 * `apply`: confirmed, files not moved yet. `page-data`: files are in place,
 * browser storage is not. `rollback`: undo the files. `old-page-data`: files
 * are back, browser storage may not be.
 */
export type ImportState = 'apply' | 'page-data' | 'rollback' | 'old-page-data';

export interface ISwapItem {
  /** A folder directly in the user data folder. */
  readonly name: string;
  readonly hadOld: boolean;
  readonly hasNew: boolean;
}

export interface IImportJournal {
  readonly state: ImportState;
  readonly items: readonly ISwapItem[];
  /** Folder in the user data folder that keeps what was replaced. */
  readonly previous: string;
  /** The export of the old data made before anything changed. */
  readonly backup: string;
  /** Why the import is being undone. */
  readonly error?: string;
}

type Rename = (from: string, to: string) => Promise<void>;

export async function readJournal(
  userDataPath: string,
): Promise<IImportJournal | null> {
  try {
    return JSON.parse(
      await fs.readFile(path.join(userDataPath, JOURNAL), 'utf8'),
    ) as IImportJournal;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function writeJournal(
  userDataPath: string,
  journal: IImportJournal,
): Promise<void> {
  const file = path.join(userDataPath, JOURNAL);
  const handle = await fs.open(`${file}.tmp`, 'w', 0o600);
  try {
    await handle.writeFile(JSON.stringify(journal));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(`${file}.tmp`, file);
}

/** Ends an import: the journal goes first, so the rest is never replayed. */
export async function clearImport(userDataPath: string): Promise<void> {
  await fs.rm(path.join(userDataPath, JOURNAL), { force: true });
  await fs.rm(path.join(userDataPath, STAGING_DIR), {
    recursive: true,
    force: true,
  });
}

/**
 * Which folders an import of the staged files replaces. Replays are replaced
 * only by a file that holds some: earlier versions did not export them.
 */
export async function planSwap(userDataPath: string): Promise<ISwapItem[]> {
  const staged = path.join(userDataPath, STAGING_DIR, STAGED_FILES);
  const live = await fs.readdir(userDataPath);
  const incoming = await fs.readdir(staged);
  const names = new Set([
    'data',
    'matches',
    ...live.filter((name) => OLDER_MATCHES.test(name)),
    ...incoming,
  ]);
  return [...names].sort().map((name) => ({
    name,
    hadOld: live.includes(name),
    hasNew: incoming.includes(name),
  }));
}

/** Moves the staged folders into place. Safe to run again after a crash. */
export async function swapIn(
  userDataPath: string,
  journal: IImportJournal,
  rename: Rename = fs.rename,
): Promise<void> {
  const staged = path.join(userDataPath, STAGING_DIR, STAGED_FILES);
  const previous = path.join(userDataPath, journal.previous);
  await fs.mkdir(previous, { recursive: true });
  await prepareDataFolder(userDataPath, previous);
  await prepareReplays(userDataPath, previous);
  for (const database of [MAIN_DB, MATCHES_DB]) {
    // After a crash the old folder may already be set aside.
    const aside = path.join(previous, database);
    const replaced = (await exists(aside))
      ? aside
      : path.join(userDataPath, database);
    const imported = path.join(staged, database);
    const before = (await exists(replaced)) ? replaced : null;
    // An export without this database still gets one, for the identity of this
    // computer or the devices it remembers. The folder is gone once it was
    // moved into place.
    const makesOne =
      before !== null &&
      (database === MAIN_DB || holdsRows(before, LOCAL_DEVICES));
    if (!(await exists(makesOne ? path.dirname(imported) : imported))) continue;
    if (database === MATCHES_DB && !(await exists(imported)))
      await adoptOlderMatches(staged, imported);
    if (before) carryOverSecrets(before, imported);
    if (database === MAIN_DB) {
      restoreLocalRows(before, imported, LOCAL_SEATS);
      await takeOwnership(
        imported,
        before,
        path.join(userDataPath, STAGING_DIR, SOLO_SIGN_INS),
      );
    } else {
      restoreLocalRows(before, imported, LOCAL_DEVICES);
    }
  }
  for (const { name, hasNew } of journal.items) {
    const live = path.join(userDataPath, name);
    const aside = path.join(previous, name);
    const incoming = path.join(staged, name);
    const waiting = hasNew && (await exists(incoming));
    // Without a staged folder left, what is live is already the new one.
    if (!(await exists(aside)) && (await exists(live))) {
      if (!hasNew || waiting) await rename(live, aside);
    }
    if (waiting) await rename(incoming, live);
  }
}

/** Puts the replaced folders back. Safe to run again after a crash. */
export async function swapBack(
  userDataPath: string,
  journal: IImportJournal,
): Promise<void> {
  const staged = path.join(userDataPath, STAGING_DIR, STAGED_FILES);
  for (const { name, hadOld, hasNew } of journal.items) {
    const live = path.join(userDataPath, name);
    const aside = path.join(userDataPath, journal.previous, name);
    if (await exists(aside)) {
      await fs.rm(live, { recursive: true, force: true });
      await fs.rename(aside, live);
    } else if (!hadOld && hasNew && !(await exists(path.join(staged, name)))) {
      await fs.rm(live, { recursive: true, force: true });
    }
  }
  // Empty unless something else was put there.
  await fs.rmdir(path.join(userDataPath, journal.previous)).catch(() => {});
}

/**
 * The app opens the newest older match database when there is no current one
 * (`main.matchStorage.ts`). One made here for the remembered devices would end
 * that, so the same older database becomes the current one now.
 */
async function adoptOlderMatches(
  staged: string,
  imported: string,
): Promise<void> {
  const number = (name: string) => Number(name.split('-').pop());
  const [newest] = (await fs.readdir(staged))
    .filter((name) => OLDER_MATCHES.test(name))
    .sort((a, b) => number(b) - number(a));
  if (newest)
    await fs.rename(
      path.join(staged, newest, path.basename(imported)),
      imported,
    );
}

/** Gives the staged data folder the app's own files of this computer. */
async function prepareDataFolder(
  userDataPath: string,
  previous: string,
): Promise<void> {
  const staged = path.join(userDataPath, STAGING_DIR, STAGED_FILES, 'data');
  if (!(await exists(staged))) return;
  const live = path.join(userDataPath, 'data');
  // After a crash the old folder may already be set aside.
  const old = (await exists(path.join(previous, 'data')))
    ? path.join(previous, 'data')
    : live;
  const names = await fs.readdir(old).catch(() => []);
  for (const name of names) {
    if (name === '.metadata' || APP_FILE.test(name)) {
      await fs.cp(path.join(old, name), path.join(staged, name), {
        recursive: true,
      });
    }
  }
}

/**
 * Gives the staged replays this computer's list of older recordings it already
 * copied, so that replaced or deleted ones do not come back at the next start.
 */
async function prepareReplays(
  userDataPath: string,
  previous: string,
): Promise<void> {
  const staged = path.join(
    userDataPath,
    STAGING_DIR,
    STAGED_FILES,
    REPLAYS_DIR,
  );
  if (!(await exists(staged))) return;
  // After a crash the old folder may already be set aside.
  for (const old of [previous, userDataPath]) {
    const list = path.join(old, REPLAYS_DIR, COPIED_REPLAYS_FILE);
    if (!(await exists(list))) continue;
    await fs.copyFile(list, path.join(staged, COPIED_REPLAYS_FILE));
    return;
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
