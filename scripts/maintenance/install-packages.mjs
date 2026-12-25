/**
 * Fills node_modules the way `npm ci` does, but takes it from an earlier
 * install of the same packages on this machine when there is one:
 *
 *   node scripts/maintenance/install-packages.mjs           (or npm run setup)
 *   node scripts/maintenance/install-packages.mjs --fresh   npm ci, stored anew
 *
 * It is a btrfs snapshot of the stored one: made without visiting its 26,000
 * files, and sharing their disk space until either side writes, so changing one
 * never changes the other. node_modules is then a btrfs subvolume, which
 * `npm`, `rm -r` and `git worktree remove` treat as a folder; hard links and
 * renames into or out of it fail (EXDEV). Without btrfs, and on hosted machines,
 * this runs `npm ci`.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isHosted } from '../jest/local-run.mjs';

const DAY = 24 * 60 * 60 * 1000;
/** A stored install that no worktree asked for in this time is dropped. */
const KEEP_DAYS = 7;
const WINDOWS = process.platform === 'win32';

/** Parts of package.json that do not change which packages are installed. */
const NOT_INSTALLED = ['scripts', 'version', 'description', 'lint-staged'];
/** Settings `npm run` adds by itself: about folders and npm, not packages. */
const ADDED_BY_NPM =
  /^npm_config_(?:user_agent|local_prefix|global_prefix|prefix|npm_version|node_gyp|init_module|noproxy|cache|userconfig|globalconfig)$/i;
/** What npm runs for the project itself, in order, once packages are in place. */
const PROJECT_SCRIPTS = [
  'preinstall',
  'install',
  'postinstall',
  'prepublish',
  'preprepare',
  'prepare',
  'postprepare',
];

const root = process.cwd();
const target = path.join(root, 'node_modules');
const store = path.join(
  process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'),
  'mekstation',
  'node-modules',
);
const project = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const readOr = (file, otherwise) =>
  fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : otherwise;

const remove = (folder) =>
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });

/**
 * Removes a stored install. It loses its name first, so that no other worktree
 * takes a half removed one.
 */
function dropStored(entry) {
  const old = path.join(store, `partial-${randomUUID()}`);
  try {
    fs.renameSync(entry, old);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return;
  }
  remove(old);
}

/** Names the install that `npm ci` would make here now. */
function installKey() {
  const packages = Object.entries(project).filter(
    ([name]) => !NOT_INSTALLED.includes(name),
  );
  const settings = Object.entries(process.env)
    .filter(
      ([name]) =>
        name === 'NODE_ENV' ||
        (/^npm_config_/i.test(name) && !ADDED_BY_NPM.test(name)),
    )
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const npm = spawnSync('npm', ['--version'], {
    encoding: 'utf8',
    shell: WINDOWS,
  });
  const parts = [
    fs.readFileSync('package-lock.json', 'utf8'),
    packages,
    settings,
    readOr('.npmrc', null),
    readOr(path.join(os.homedir(), '.npmrc'), null),
    npm.stdout,
    process.version,
    process.platform,
    process.arch,
  ];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

const succeeds = (command, ...args) =>
  spawnSync(command, args, { stdio: 'ignore' }).status === 0;

function npmCi() {
  const { status } = spawnSync(
    'npm',
    ['ci', '--prefer-offline', '--no-audit', '--no-fund'],
    { stdio: 'inherit', shell: WINDOWS },
  );
  if (status !== 0) process.exit(status ?? 1);
}

/** Puts the stored install in place of node_modules. */
function useStored(stored) {
  const aside = path.join(root, `temp-node-modules-${process.pid}`);
  fs.mkdirSync(aside);
  if (!succeeds('btrfs', 'subvolume', 'snapshot', stored, `${aside}/new`)) {
    remove(aside);
    return false;
  }
  if (fs.lstatSync(target, { throwIfNoEntry: false }))
    fs.renameSync(target, `${aside}/old`);
  fs.renameSync(`${aside}/new`, target);
  remove(aside);
  return true;
}

/** Runs the project's own install scripts, as npm does at the end. */
function runProjectScripts() {
  const bin = path.join(target, '.bin');
  for (const name of PROJECT_SCRIPTS) {
    const command = project.scripts?.[name];
    if (!command) continue;
    const { status } = spawnSync(command, {
      shell: true,
      stdio: 'inherit',
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        npm_lifecycle_event: name,
      },
    });
    if (status !== 0) {
      console.error(`The ${name} script failed.`);
      process.exit(status ?? 1);
    }
  }
}

/** Stores this fresh install. It gets its name only once it is complete. */
function save(entry) {
  const partial = path.join(store, `partial-${randomUUID()}`);
  const copy = path.join(partial, 'node_modules');
  fs.mkdirSync(partial, { recursive: true });
  if (
    !succeeds('btrfs', 'subvolume', 'create', copy) ||
    !succeeds('cp', '-a', '--reflink=always', `${target}/.`, copy)
  ) {
    remove(partial);
    return;
  }
  dropStored(entry);
  try {
    fs.renameSync(partial, entry);
  } catch {
    // Another worktree stored the same install a moment earlier.
    remove(partial);
  }
}

/** Drops stored installs, finished or not, that nobody used for a while. */
function dropOld() {
  if (!fs.existsSync(store)) return;
  for (const name of fs.readdirSync(store)) {
    const entry = path.join(store, name);
    const used = fs.statSync(entry, { throwIfNoEntry: false })?.mtimeMs;
    if (used && Date.now() - used > KEEP_DAYS * DAY) dropStored(entry);
  }
}

if (isHosted()) {
  npmCi();
} else {
  const entry = path.join(store, installKey());
  const stored = path.join(entry, 'node_modules');
  if (
    !process.argv.includes('--fresh') &&
    fs.existsSync(stored) &&
    useStored(stored)
  ) {
    const now = new Date();
    fs.utimesSync(entry, now, now);
    runProjectScripts();
    console.log('[setup] node_modules taken from an earlier install.');
  } else {
    npmCi();
    save(entry);
  }
  dropOld();
}
