// Carries saved games out of the build folder before a build deletes it.
//
// Until December 2026 `npm start` kept its databases and replays inside
// .next/standalone, which every build replaces. Now it keeps them in the
// project folder (start-standalone.mjs). A server started directly from
// .next/standalone still writes there.
//
// Order: copy, check the copy, put it in place with one rename, compare it once
// more, and only then remove the original. Stopped at any point, a complete set
// exists, and the next run finishes the job.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const DATED = 'from-build-';
/** Files SQLite keeps beside a database while it is open or after a crash. */
const COMPANION = /-(?:wal|shm|journal)$/;
/** Markers of the browser tests, never a player's. */
const TEST_MARKERS = '.e2e-fault';

/** A refusal whose message is complete; it needs no stack trace. */
export class SavesNotCarriedError extends Error {}

const exists = (file) => fs.lstatSync(file, { throwIfNoEntry: false }) != null;

/** Files below `dir` worth keeping. Older builds copied `-wal` files without their database; those are not. */
function savedFiles(dir) {
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .filter((file) => file.split(path.sep)[0] !== TEST_MARKERS)
    .filter(
      (file) =>
        !COMPANION.test(file) ||
        exists(path.join(dir, file.replace(COMPANION, ''))),
    );
}

/** Whether it starts like a database. SQLite deletes the log of a file that does not. */
function looksLikeDatabase(file) {
  const start = Buffer.alloc(16);
  const handle = fs.openSync(file, 'r');
  try {
    fs.readSync(handle, start, 0, start.length, 0);
  } finally {
    fs.closeSync(handle);
  }
  return start.toString('latin1') === 'SQLite format 3\0';
}

/**
 * Opens a database alone and writes its log file into it, so that one file
 * holds everything. False when it is damaged: it is then copied as it is.
 */
function closeDatabase(file) {
  if (!looksLikeDatabase(file)) return false;
  const Database = createRequire(import.meta.url)('better-sqlite3');
  let db;
  try {
    db = new Database(file, { fileMustExist: true, timeout: 1000 });
    // Refused while any other connection is open.
    if (db.pragma('journal_mode = DELETE', { simple: true }) !== 'delete') {
      throw Object.assign(new Error('in use'), { code: 'SQLITE_BUSY' });
    }
    return db.pragma('quick_check', { simple: true }) === 'ok';
  } catch (error) {
    if (/^SQLITE_(?:BUSY|LOCKED)/.test(error.code)) {
      throw new SavesNotCarriedError(
        `MekStation is still running and uses the saved games in ${path.dirname(file)}. Stop it, then run this command again. Nothing was moved.`,
      );
    }
    if (/^SQLITE_(?:NOTADB|CORRUPT)/.test(error.code)) return false;
    throw error;
  } finally {
    db?.close();
  }
}

const databasesIn = (dir) =>
  savedFiles(dir)
    .filter((file) => file.endsWith('.db'))
    .map((file) => path.join(dir, file));

function sameContents(left, right) {
  const size = fs.statSync(right, { throwIfNoEntry: false })?.size;
  if (fs.statSync(left).size !== size) return false;
  const files = [fs.openSync(left, 'r')];
  try {
    files.push(fs.openSync(right, 'r'));
    const [a, b] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
    for (;;) {
      const read = fs.readSync(files[0], a, 0, a.length, null);
      if (read !== fs.readSync(files[1], b, 0, b.length, null)) return false;
      if (read === 0) return true;
      if (a.compare(b, 0, read, 0, read) !== 0) return false;
    }
  } finally {
    files.forEach((file) => fs.closeSync(file));
  }
}

const isCopied = (from, to) =>
  savedFiles(from).every((file) =>
    sameContents(path.join(from, file), path.join(to, file)),
  );

/** Copies the files, waits until the disk has them, and checks the copy. */
function copyAndCheck(from, to, readable) {
  for (const file of savedFiles(from)) {
    const target = path.join(to, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(from, file), target);
    const handle = fs.openSync(target, 'r+');
    try {
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
  }
  const opens = databasesIn(to).every(
    (file) =>
      !readable.has(path.join(from, path.relative(to, file))) ||
      closeDatabase(file),
  );
  if (!opens || !isCopied(from, to)) {
    throw new Error('the copy differs from the original');
  }
}

/** Fills `target` in one step: it is either absent or complete. */
function putInPlace(target, stage, fill) {
  fs.rmSync(stage, { recursive: true, force: true });
  try {
    fs.mkdirSync(stage, { recursive: true });
    fill(stage);
    if (exists(target)) fs.rmdirSync(target);
    fs.renameSync(stage, target);
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}

const isFree = (dir) =>
  !exists(dir) ||
  (!fs.lstatSync(dir).isSymbolicLink() && fs.readdirSync(dir).length === 0);

/** The folders in `data` that hold saves an earlier build moved there. */
export function datedFolders(data) {
  return exists(data)
    ? fs
        .readdirSync(data)
        .filter((name) => name.startsWith(DATED))
        .map((name) => path.join(data, name))
    : [];
}

function newDatedFolder(data) {
  const base = path.join(
    data,
    `${DATED}${new Date().toISOString().slice(0, 10)}`,
  );
  let folder = base;
  for (let n = 2; exists(folder); n += 1) folder = `${base}-${n}`;
  return folder;
}

/** The command that opens the saves in a dated folder, for this system's shell. */
function openCommand(folder) {
  const settings = [
    ['DATABASE_PATH', 'mekstation.db'],
    ['MULTIPLAYER_DB_PATH', 'multiplayer-matches.db'],
    ['REPLAY_LIBRARY_ROOT', 'simulation-reports'],
  ]
    .filter(([, name]) => exists(path.join(folder, name)))
    .map(([variable, name]) => [
      variable,
      variable === 'REPLAY_LIBRARY_ROOT' ? folder : path.join(folder, name),
    ]);
  return process.platform === 'win32'
    ? `${settings.map(([name, value]) => `$env:${name}='${value.replaceAll("'", "''")}'; `).join('')}npm start`
    : `${settings.map(([name, value]) => `${name}='${value.replaceAll("'", "'\\''")}' `).join('')}npm start`;
}

function carry(built, sources, data, say) {
  // Every database first: a running game stops the whole step before a copy.
  const readable = new Set(
    sources.flatMap(({ from }) => databasesIn(from)).filter(closeDatabase),
  );
  for (const source of sources) {
    // A run stopped after the switch left the original behind.
    source.to = [
      source.home,
      ...datedFolders(data).map((dir) => path.join(dir, source.inDated)),
    ].find((dir) => exists(dir) && isCopied(source.from, dir));
  }
  for (const source of sources) {
    if (source.to || !isFree(source.home)) continue;
    putInPlace(source.home, `${source.home}.partial`, (stage) =>
      copyAndCheck(source.from, stage, readable),
    );
    source.to = source.home;
    say(
      `Your ${source.what} were in ${source.from}, which a build deletes. They are now in ${source.to}, where npm start uses them.`,
    );
  }
  const others = sources.filter((source) => !source.to);
  if (others.length > 0) {
    const folder = newDatedFolder(data);
    putInPlace(folder, path.join(data, 'from-build.partial'), (stage) => {
      for (const { from, inDated } of others) {
        copyAndCheck(from, path.join(stage, inDated), readable);
      }
    });
    for (const source of others) {
      source.to = path.join(folder, source.inDated);
      say(
        `Your ${source.what} were in ${source.from}, which a build deletes. They are now in ${source.to}. npm start does not show them, because it uses the ones that were already in ${source.home}. Nothing was overwritten.`,
      );
    }
    say(
      `To open the ones in ${folder}, stop MekStation and run this in ${path.dirname(data)}${process.platform === 'win32' ? ' (PowerShell)' : ''}:\n${openCommand(folder)}`,
    );
  }
  for (const { from, to } of sources) {
    databasesIn(from).forEach(closeDatabase);
    if (!isCopied(from, to)) {
      throw new Error('the original changed while it was copied');
    }
    // One rename ends the original; what is left of it is no save any more.
    const finished = `${from}.carried`;
    fs.rmSync(finished, { recursive: true, force: true });
    fs.renameSync(from, finished);
    fs.rmSync(finished, { recursive: true, force: true });
  }
}

/**
 * Brings the databases and replays in `<root>/.next/standalone` to the project
 * folder, or to a new dated folder in its `data` when something is there.
 * Throws when it cannot; the caller must then not touch the build folder.
 *
 * @param {string} root
 * @param {{ databases?: boolean, replays?: boolean, say?: (message: string) => void }} [options]
 */
export function keepSaves(
  root,
  { databases = true, replays = true, say = console.log } = {},
) {
  const built = path.join(root, '.next', 'standalone');
  const data = path.join(root, 'data');
  const sources = [
    databases && { what: 'saved games', folder: 'data', inDated: '' },
    replays && {
      what: 'saved replays',
      folder: 'simulation-reports',
      inDated: 'simulation-reports',
    },
  ]
    .filter(Boolean)
    .map((source) => ({
      ...source,
      from: path.join(built, source.folder),
      home: path.join(root, source.folder),
    }))
    .filter(({ from }) => savedFiles(from).length > 0);
  if (sources.length === 0) return;
  try {
    carry(built, sources, data, (message) => say(`[saves] ${message}`));
  } catch (error) {
    if (error instanceof SavesNotCarriedError) throw error;
    throw new SavesNotCarriedError(
      `Your saved games in ${sources.map(({ from }) => from).join(' and ')} could not be copied to ${root}: ${error.message}. They are still where they were. This command stops here, because a build would delete them. Solve the problem and run it again.`,
      { cause: error },
    );
  }
}

/** `keepSaves` for a command: a refusal is printed and ends the process. */
export function keepSavesOrExit(root, options) {
  try {
    keepSaves(root, options);
  } catch (error) {
    if (!(error instanceof SavesNotCarriedError)) throw error;
    console.error(`[saves] ${error.message}`);
    process.exit(1);
  }
}
