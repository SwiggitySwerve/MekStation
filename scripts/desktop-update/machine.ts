/**
 * Installs, runs and inspects MekStation on a disposable Windows machine.
 * It kills MekStation and changes its saved data, so it refuses to load
 * anywhere but on a hosted runner.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';

assert.equal(
  process.env.RUNNER_ENVIRONMENT,
  'github-hosted',
  'This test installs and removes MekStation; run it on a hosted runner only.',
);

export const MATCH_DB = 'multiplayer-matches.db';
export const userData = path.join(
  process.env.APPDATA ?? '',
  'mekstation-desktop',
);
export const logs = path.resolve('update-test-logs');
fs.mkdirSync(logs, { recursive: true });

const windowLog = path.join(logs, 'windows.jsonl');
const here = import.meta.dirname;

export interface IShownWindow {
  readonly process: string;
  readonly title: string;
  readonly body: string;
}

export interface IInstall {
  readonly root: 'HKCU' | 'HKLM';
  readonly version: string;
  readonly directory: string;
}

export function log(message: string): void {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

/** Starts logging windows and answering the installer's; returns the stop. */
export function watchWindows(): () => void {
  fs.writeFileSync(windowLog, '');
  const watcher = spawn(
    'powershell.exe',
    [
      ...['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'],
      path.join(here, 'watch-windows.ps1'),
      ...['-Log', windowLog],
    ],
    { stdio: 'inherit' },
  );
  return () => watcher.kill();
}

export function shownWindows(): IShownWindow[] {
  const lines = fs.readFileSync(windowLog, 'utf8').split('\n').filter(Boolean);
  return lines.map((line) => JSON.parse(line) as IShownWindow);
}

export async function waitFor<T>(
  what: string,
  check: () => T | Promise<T>,
  seconds: number,
): Promise<NonNullable<T>> {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await sleep(500);
  }
  throw new Error(`Timed out after ${seconds} s waiting for ${what}`);
}

/** Runs an installer and returns its exit code. `/D=` must come last. */
export async function runInstaller(
  installer: string,
  args: readonly string[],
): Promise<number | null> {
  log(`install: ${path.basename(installer)} ${args.join(' ')}`);
  // NSIS reads /D= unquoted, even with spaces, so Node must not add quotes.
  const child = spawn(installer, args, {
    argv0: `"${installer}"`,
    stdio: 'ignore',
    windowsVerbatimArguments: true,
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('The installer did not finish within 6 minutes'));
    }, 360_000);
    child.once('error', reject);
    child.once('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  log(`installer exit code ${code}`);
  return code;
}

/** What Windows lists under installed apps for MekStation. */
export function installs(): IInstall[] {
  return (['HKCU', 'HKLM'] as const).flatMap((root) => {
    const key = `${root}\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall`;
    const { stdout } = spawnSync('reg', ['query', key, '/s'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout.split(/\r?\n\r?\n/).flatMap((block) => {
      const value = (name: string) =>
        new RegExp(`^\\s+${name}\\s+REG_SZ\\s+(.*?)\\s*$`, 'm').exec(
          block,
        )?.[1];
      const uninstaller = /"(.*?)"/.exec(value('UninstallString') ?? '')?.[1];
      const version = value('DisplayVersion');
      if (!uninstaller?.endsWith('Uninstall MekStation.exe') || !version) {
        return [];
      }
      return [{ root, version, directory: path.dirname(uninstaller) }];
    });
  });
}

/** Starts the app and waits until its server answers and has its database. */
export async function startApp(exe: string): Promise<void> {
  log(`start: ${exe}`);
  const output = fs.openSync(path.join(logs, 'app.log'), 'a');
  spawn(exe, [], {
    detached: true,
    env: {
      ...process.env,
      // Keep the update check away from the network.
      MEKSTATION_UPDATE_FEED_BASE_URL: 'http://127.0.0.1:9',
    },
    stdio: ['ignore', output, output],
  }).unref();
  fs.closeSync(output);
  await waitForServer();
}

export async function waitForServer(): Promise<void> {
  await waitFor(
    'the MekStation server',
    () =>
      fetch('http://127.0.0.1:3001/api/health').then(
        (response) => response.ok,
        () => false,
      ),
    240,
  );
  log('server ready');
}

/** Ends every MekStation process at once, as a crash would. */
export async function killApp(): Promise<void> {
  spawnSync('taskkill', ['/F', '/T', '/FI', 'IMAGENAME eq MekStation*']);
  await waitFor(
    'MekStation to stop',
    () =>
      !spawnSync('tasklist', ['/FI', 'IMAGENAME eq MekStation*'], {
        encoding: 'utf8',
      }).stdout.includes('MekStation'),
    30,
  );
}

export const appExe = (directory: string): string =>
  path.join(directory, 'MekStation.exe');

/** Where 2.1.3 keeps its matches. */
export const oldDatabase = (directory: string): string =>
  path.join(directory, 'resources', 'next-standalone', 'data', MATCH_DB);

/** Where 2.1.3 keeps its replays, below its server's folder. */
const oldReplays = (directory: string): string =>
  path.join(directory, 'resources', 'next-standalone', 'simulation-reports');

const recording = (id: string): string => path.join('quick', `${id}.jsonl`);

/** Saves a replay in an install folder, as 2.1.3 does after a quick game. */
export function saveReplay(directory: string, id: string): void {
  const file = path.join(oldReplays(directory), recording(id));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `replay ${id}`);
  const entry = {
    id,
    replaySource: 'quick',
    path: `quick/${id}.jsonl`,
    createdAt: new Date().toISOString(),
    turns: 3,
    winner: 'player',
    bvTotal: 3000,
  };
  fs.writeFileSync(
    path.join(oldReplays(directory), 'replay-index.json'),
    JSON.stringify([entry]),
  );
}

/** The running app lists the replay, and its recording is in user data. */
export async function expectReplay(id: string): Promise<void> {
  const response = await fetch('http://127.0.0.1:3001/api/replay-library');
  const { entries } = (await response.json()) as { entries: { id: string }[] };
  assert.ok(
    entries.some((entry) => entry.id === id),
    `${id} is listed: ${JSON.stringify(entries)}`,
  );
  const file = path.join(userData, 'simulation-reports', recording(id));
  assert.equal(fs.readFileSync(file, 'utf8'), `replay ${id}`);
  log(`replay ${id} kept`);
}

function writer(directory: string, args: readonly string[]) {
  return spawn(
    appExe(directory),
    [path.join(here, 'match-writer.mjs'), ...args],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' },
  );
}

/** Commits a match that exists only in the -wal, and proves that it does. */
export async function seedMatch(
  directory: string,
  database: string,
  id: string,
): Promise<void> {
  const child = writer(directory, ['seed', database, id]);
  await new Promise((resolve) => child.once('exit', resolve));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wal-check-'));
  const alone = path.join(scratch, 'without-wal.db');
  fs.copyFileSync(database, alone);
  assert.ok(!readMatches(alone).has(id), `${id} is only in the -wal`);
  for (const suffix of ['', '-wal']) {
    fs.copyFileSync(database + suffix, path.join(scratch, `with.db${suffix}`));
  }
  assert.ok(readMatches(path.join(scratch, 'with.db')).has(id), `${id} saved`);
  log(`seeded ${id} in ${database} (-wal only)`);
}

/**
 * Keeps every other program from opening a file until the returned release is
 * called. Denying access would not do: an administrator can bypass that.
 * PowerShell because Node always opens files shared. It opens the file for
 * writing too: on the hosted runner, Node could still read it otherwise.
 */
export async function lockFile(file: string): Promise<() => Promise<void>> {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$file = [IO.File]::Open($env:FILE_TO_LOCK, 'Open', 'ReadWrite', 'None')",
    "[Console]::Out.WriteLine('locked')",
    'while ($file.CanRead) { Start-Sleep -Milliseconds 500 }',
  ].join('; ');
  const child = spawn('powershell.exe', ['-NoProfile', '-Command', script], {
    env: { ...process.env, FILE_TO_LOCK: file },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  const first = await Promise.race([once(child.stdout, 'data'), exited]);
  assert.match(String(first[0]), /locked/, `${file} is locked`);
  return async () => {
    assert.equal(child.exitCode, null, `${file} was locked until now`);
    child.kill();
    await exited;
  };
}

/** Keeps committing matches from the installed app until it is stopped. */
export async function startWriting(
  directory: string,
  database: string,
): Promise<() => string[]> {
  const committed = path.join(logs, 'committed.txt');
  fs.writeFileSync(committed, '');
  writer(directory, ['loop', database, committed]);
  const ids = () => fs.readFileSync(committed, 'utf8').split('\n').slice(0, -1);
  await waitFor('the first live matches', () => ids().length > 20, 60);
  return ids;
}

/** Every match id in a database, after SQLite's own integrity check. */
export function readMatches(database: string): Set<string> {
  const db = new DatabaseSync(database);
  try {
    const check = db.prepare('PRAGMA integrity_check').all();
    assert.deepEqual(
      check.map((row) => row.integrity_check),
      ['ok'],
      `integrity_check of ${database}`,
    );
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE name = 'mp_matches'")
      .get();
    if (!table) return new Set();
    const rows = db.prepare('SELECT match_id FROM mp_matches').all();
    return new Set(rows.map((row) => String(row.match_id)));
  } finally {
    db.close();
  }
}

/** The folders in user data that hold copies rescued by the installer. */
export function rescueFolders(): string[] {
  if (!fs.existsSync(userData)) return [];
  return fs
    .readdirSync(userData)
    .filter((name) => name.startsWith('pre-update-matches'))
    .map((name) => path.join(userData, name));
}

/**
 * Gives the new app a database, as 2.1.3 leaves it before the first match. The
 * new app makes none itself until somebody plays online.
 */
export function copyToUserData(database: string): void {
  const target = path.join(userData, 'matches', MATCH_DB);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  for (const suffix of ['', '-wal']) {
    if (fs.existsSync(database + suffix)) {
      fs.copyFileSync(database + suffix, target + suffix);
    }
  }
}

/** The database the new app uses; it must be the only one in user data. */
export function currentDatabase(): string {
  const found = fs
    .readdirSync(userData, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(userData, entry.name))
    .filter((directory) => !rescueFolders().includes(directory))
    .map((directory) => path.join(directory, MATCH_DB))
    .filter((file) => fs.existsSync(file));
  assert.equal(found.length, 1, `one match database in user data: ${found}`);
  return found[0];
}
