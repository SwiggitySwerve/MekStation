/**
 * Updates the published 2.1.3 to a new build on a hosted Windows runner and
 * checks that saved multiplayer matches and replays survive.
 *
 *   node scripts/desktop-update/run-case.ts <case>
 *
 * Needs OLD_INSTALLER, NEW_INSTALLER, NEW_PORTABLE, NEW_VERSION and
 * NO_COPY_CHECK_INSTALLER.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  appExe,
  copyToUserData,
  currentDatabase,
  expectReplay,
  installs,
  killApp,
  lockFile,
  log,
  MATCH_DB,
  oldDatabase,
  readMatches,
  rescueFolders,
  runInstaller,
  saveReplay,
  seedMatch,
  shownWindows,
  startApp,
  startWriting,
  userData,
  waitFor,
  waitForServer,
  watchWindows,
} from './machine.ts';

const OLD_VERSION = '2.1.3';
const OLDER_MATCHES_TITLE = 'Older Multiplayer Matches';

function required(name: string): string {
  const value = process.env[name];
  assert.ok(value, `${name} is set`);
  return value;
}

const oldInstaller = path.resolve(required('OLD_INSTALLER'));
const newInstaller = path.resolve(required('NEW_INSTALLER'));
const newPortable = path.resolve(required('NEW_PORTABLE'));
const newVersion = required('NEW_VERSION');
const noCopyCheckInstaller = path.resolve(required('NO_COPY_CHECK_INSTALLER'));

/** Installs 2.1.3 and returns its folder. */
async function installOld(
  args: readonly string[] = ['/currentuser'],
): Promise<string> {
  const before = installs().map((install) => install.directory);
  assert.equal(await runInstaller(oldInstaller, ['/S', ...args]), 0);
  const added = installs().filter(
    (install) => !before.includes(install.directory),
  );
  assert.equal(added.length, 1, 'one new install');
  assert.equal(added[0].version, OLD_VERSION);
  return added[0].directory;
}

/** Lets 2.1.3 create its database, then adds a match only its -wal holds. */
async function saveOldMatch(directory: string, id: string): Promise<void> {
  await startApp(appExe(directory));
  await killApp();
  await seedMatch(directory, oldDatabase(directory), id);
}

async function update(args: readonly string[]): Promise<void> {
  assert.equal(await runInstaller(newInstaller, args), 0);
}

function newInstall() {
  const found = installs();
  assert.equal(found.length, 1, `one install left: ${JSON.stringify(found)}`);
  assert.equal(found[0].version, newVersion);
  return found[0];
}

/** Starts the updated app, stops it, and checks the matches it uses. */
async function expectMatches(ids: readonly string[]): Promise<void> {
  await startApp(appExe(newInstall().directory));
  await killApp();
  const saved = readMatches(currentDatabase());
  const missing = ids.filter((id) => !saved.has(id));
  assert.deepEqual(missing, [], `${missing.length} of ${ids.length} lost`);
  log(`all ${ids.length} matches present, integrity_check ok`);
}

/** Updates while 2.1.3 is open and saving matches. */
async function updateWhileRunning(args: readonly string[]): Promise<void> {
  const directory = await installOld();
  await saveOldMatch(directory, 'saved-before');
  await startApp(appExe(directory));
  const committed = await startWriting(directory, oldDatabase(directory));
  await update(args);
  const ids = committed();
  log(`${ids.length} matches were committed before MekStation was closed`);
  await expectMatches(['saved-before', ...ids]);
  assert.ok(!fs.existsSync(directory), 'the old folder is gone');
}

/** Hashes of everything a failed update must leave alone. */
function fingerprint(directory: string): string[] {
  const data = path.dirname(oldDatabase(directory));
  const files = [
    appExe(directory),
    path.join(directory, 'resources', 'app.asar'),
    ...fs.readdirSync(data).map((name) => path.join(data, name)),
  ];
  return files.map(
    (file) =>
      `${file} ${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`,
  );
}

const failureWindows = () =>
  shownWindows().filter(({ body }) => /could not copy/i.test(body));

async function failedRescue(): Promise<void> {
  const directory = await installOld();
  await saveOldMatch(directory, 'first');
  const blocker = path.join(userData, 'pre-update-matches.partial');
  fs.writeFileSync(blocker, 'in the way');
  const before = fingerprint(directory);

  assert.equal(await runInstaller(newInstaller, ['/S']), 2);
  assert.equal(failureWindows().length, 0, 'a plain silent install is silent');
  fs.rmSync(blocker);
  const inUse = fs.openSync(oldDatabase(directory), 'r+');
  assert.equal(await runInstaller(newInstaller, ['--updated', '/S']), 2);
  fs.closeSync(inUse);
  assert.deepEqual(fingerprint(directory), before, 'old version unchanged');
  assert.deepEqual(rescueFolders(), [], 'nothing half-copied is left');
  assert.deepEqual(
    installs().map(({ version }) => version),
    [OLD_VERSION],
  );
  const shown = failureWindows();
  assert.ok(shown.length > 0, 'a silent update shows why it stopped');
  assert.match(shown[0].body, /uninstall/i);
  log(`message shown: ${shown[0].body}`);

  await saveOldMatch(directory, 'second');
  await update(['--updated', '/S']);
  await expectMatches(['first', 'second']);
}

const INCOMPLETE_COPY = 'the app must not find an incomplete copy';

/** Another program locks the -wal, which holds the newest matches. */
async function failedCopy(installer = newInstaller): Promise<void> {
  const directory = await installOld();
  await saveOldMatch(directory, 'first');
  const before = fingerprint(directory);
  const target = path.join(userData, 'pre-update-matches');
  const wal = `${oldDatabase(directory)}-wal`;
  const unlock = await lockFile(wal);
  try {
    assert.throws(() => fs.readFileSync(wal), { code: 'EBUSY' });
    assert.equal(await runInstaller(installer, ['/S']), 2);
  } finally {
    await unlock();
  }
  assert.ok(!fs.existsSync(target), INCOMPLETE_COPY);
  // The database is there, so the installer got as far as copying.
  const copied = fs.readdirSync(`${target}.partial`);
  log(`copied before the failure: ${copied.join(', ')}`);
  assert.ok(copied.includes(MATCH_DB), 'the copy had started');
  assert.deepEqual(fingerprint(directory), before, 'old version unchanged');

  await update(['/S']);
  await expectMatches(['first']);
}

/** The finished copy cannot get the name the app reads. */
async function failedRename(): Promise<void> {
  const directory = await installOld();
  await saveOldMatch(directory, 'first');
  const before = fingerprint(directory);
  const target = path.join(userData, 'pre-update-matches');

  // An earlier copy that cannot be moved aside.
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'earlier'), '');
  fs.writeFileSync(`${target}-1`, 'in the way');
  assert.equal(await runInstaller(newInstaller, ['/S']), 2);
  assert.deepEqual(fs.readdirSync(target), ['earlier'], 'earlier copy kept');
  fs.rmSync(target, { recursive: true });
  fs.rmSync(`${target}-1`);

  // No earlier copy, but the name is taken.
  fs.writeFileSync(target, 'in the way');
  assert.equal(await runInstaller(newInstaller, ['/S']), 2);
  assert.deepEqual(fingerprint(directory), before, 'old version unchanged');
  fs.rmSync(target);

  await update(['/S']);
  await expectMatches(['first']);
}

const olderMatchesWindows = () =>
  shownWindows().filter(({ title }) => title === OLDER_MATCHES_TITLE);

/** The older-matches message appears on this launch and on no later one. */
async function expectOneNotice(exe: string): Promise<void> {
  await startApp(exe);
  await waitFor('the notice', () => olderMatchesWindows().length > 0, 60);
  await killApp();
  const shown = olderMatchesWindows().length;
  await startApp(exe);
  await sleep(20_000);
  await killApp();
  assert.equal(olderMatchesWindows().length, shown, 'the notice came back');
  log('older-matches notice shown once');
}

async function newDatabaseExists(): Promise<void> {
  const directory = await installOld();
  await startApp(appExe(directory));
  await killApp();
  copyToUserData(oldDatabase(directory));
  await seedMatch(directory, oldDatabase(directory), 'old-version');
  await startApp(newPortable);
  await killApp();
  await seedMatch(directory, currentDatabase(), 'new-version');

  await update(['/S']);
  await expectOneNotice(appExe(newInstall().directory));
  const current = readMatches(currentDatabase());
  assert.ok(current.has('new-version'), 'the current matches are kept');
  assert.ok(!current.has('old-version'), 'nothing was merged');
  const kept = rescueFolders();
  assert.equal(kept.length, 1);
  assert.ok(readMatches(path.join(kept[0], MATCH_DB)).has('old-version'));
}

async function bothInstalls(args: readonly string[]): Promise<void> {
  const everyone = await installOld(['/allusers']);
  await saveOldMatch(everyone, 'all-users');
  const mine = await installOld(['/currentuser']);
  await saveOldMatch(mine, 'per-user');
  assert.equal(installs().length, 2, 'both installs present');

  await update(args);
  assert.equal(newInstall().root, 'HKLM');
  assert.equal(rescueFolders().length, 2, 'matches of both installs copied');
  await expectOneNotice(appExe(newInstall().directory));
  await expectMatches(['per-user']);
  const kept = rescueFolders().map((folder) =>
    [...readMatches(path.join(folder, MATCH_DB))].join(),
  );
  assert.deepEqual(kept.sort(), ['all-users', 'per-user']);
}

async function noOldMatches(): Promise<void> {
  await installOld();
  await update(['/S']);
  assert.deepEqual(rescueFolders(), []);
  await startApp(appExe(newInstall().directory));
  await killApp();
  assert.equal(olderMatchesWindows().length, 0);

  // Replays without a match database beside them are rescued too.
  const { directory } = newInstall();
  saveReplay(directory, 'replay-only');
  await update(['/S']);
  await startApp(appExe(newInstall().directory));
  await expectReplay('replay-only');
}

const CASES: Readonly<Record<string, () => Promise<void>>> = {
  // What "Restart now" runs: visible pages, then the app starts by itself.
  'single-user': async () => {
    const directory = await installOld();
    await saveOldMatch(directory, 'single-user');
    saveReplay(directory, 'single-user');
    await update(['--updated', '--force-run']);
    await waitForServer();
    await expectReplay('single-user');
    await killApp();
    await expectMatches(['single-user']);
    assert.equal(newInstall().root, 'HKCU');
    assert.equal(olderMatchesWindows().length, 0, 'nothing to report');
  },
  'all-users': async () => {
    await saveOldMatch(await installOld(['/allusers']), 'all-users');
    await update(['/S', '/allusers']);
    await expectMatches(['all-users']);
    assert.equal(newInstall().root, 'HKLM');
  },
  // What an update installed on quit runs.
  silent: async () => {
    await saveOldMatch(await installOld(), 'silent');
    await update(['--updated', '/S']);
    await expectMatches(['silent']);
  },
  'custom-folder': async () => {
    const folder = "C:\\Player's Games\\Mech Lab\\MekStation";
    const directory = await installOld(['/currentuser', `/D=${folder}`]);
    assert.equal(directory, folder);
    await saveOldMatch(directory, 'custom-folder');
    await update(['/S']);
    await expectMatches(['custom-folder']);
    assert.equal(newInstall().directory, folder);
  },
  'failed-rescue': failedRescue,
  'failed-copy': () => failedCopy(),
  // Proves that failed-copy notices when the installer's check is missing.
  'failed-copy-unchecked': () =>
    assert.rejects(failedCopy(noCopyCheckInstaller), {
      message: INCOMPLETE_COPY,
    }),
  'failed-rename': failedRename,
  'running-new-folder': () =>
    updateWhileRunning(['/S', '/currentuser', '/D=C:\\Games New\\MekStation']),
  'running-to-all-users': () => updateWhileRunning(['/S', '/allusers']),
  'new-database-exists': newDatabaseExists,
  'both-installs': () => bothInstalls(['/S', '/allusers']),
  // "Later", then quit: the installer itself switches to all users.
  'both-installs-update': () => bothInstalls(['--updated', '/S']),
  'no-old-matches': noOldMatches,
  'miniature-uninstall': async () => {
    await update(['/S', '/currentuser']);
    const folder = path.join(
      required('LOCALAPPDATA'),
      'mekstation-desktop',
      'miniature-pack',
    );
    const model = path.join(folder, 'miniatures', 'test.board.glb');
    const saved = path.join(userData, 'data', 'test-save');
    fs.mkdirSync(path.dirname(model), { recursive: true });
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    fs.writeFileSync(model, 'model');
    fs.writeFileSync(saved, 'save');
    await update(['--updated', '/S', '/currentuser']);
    assert.equal(fs.readFileSync(model, 'utf8'), 'model');
    const uninstaller = path.join(
      newInstall().directory,
      'Uninstall MekStation.exe',
    );
    assert.equal(await runInstaller(uninstaller, ['/S', '/currentuser']), 0);
    await waitFor(
      'uninstalled models',
      () => !fs.existsSync(folder) && !installs().length,
      90,
    );
    assert.equal(fs.readFileSync(saved, 'utf8'), 'save');
  },
};

const name = process.argv[2] ?? '';
const run = CASES[name];
assert.ok(run, `unknown case "${name}"; use ${Object.keys(CASES).join(', ')}`);
const stopWatching = watchWindows();
try {
  await run();
  log(`PASS ${name}`);
} finally {
  stopWatching();
  for (const window of shownWindows()) log(`window: ${JSON.stringify(window)}`);
  await killApp();
}
