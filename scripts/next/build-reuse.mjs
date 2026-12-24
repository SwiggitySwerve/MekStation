/**
 * Decides whether the finished build in .next is exactly what a new build
 * would start from, so that `npm run build` can keep it.
 *
 * A finished build leaves a stamp: every input file with its size, time and
 * inode, every environment variable the build saw, and every file it wrote.
 * Contents are not read, so a file rewritten with the same text also counts as
 * changed. The mistake to avoid is keeping a stale build, not making a new one.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STAMP = '.next/build-stamp.json';
/** Names the newest build that started; it survives Next's own clean. */
const RUN = '.next/cache/build-run';
const FORMAT = 1;

/** Folders the build reads whole, including files that git ignores. */
const READ_WHOLE = ['src', 'packages', 'public', 'config', 'scripts'];
/**
 * Never read by a build. globals.css keeps Tailwind out of e2e/ and docs/, and
 * the build itself writes next-env.d.ts.
 */
const NOT_INPUTS = /^(?:e2e|docs)\/|^next-env\.d\.ts$/;
/** What `next build` keeps from the build before it, and the stamp itself. */
const NOT_OUTPUTS = /^\.next\/(?:cache|dev|lock|build-stamp\.json)(?:\/|$)/;

/**
 * Variables of the shell session, of npm, and of the running server. They
 * differ between two runs that build the same app, so the build does not get
 * them at all and cannot depend on them.
 */
const WITHHELD =
  /^(?:_|PWD|OLDPWD|SHLVL|INIT_CWD|NODE|BROWSER|COLUMNS|LINES|GPG_TTY|INVOCATION_ID|JOURNAL_STREAM|SYSTEMD_EXEC_PID|MANAGERPID|MANAGERPIDFDID|AI_AGENT|PORT|HOSTNAME|DATABASE_PATH|MULTIPLAYER_DB_PATH|MULTIPLAYER_STORE|MEKSTATION_COMMAND_SCREEN_BUILD_MODE|(?:npm_|CLAUDE|CODEX_|T3CODE_|T3_|SSH_|MEMORY_PRESSURE_|PLAYWRIGHT_|MEKSTATION_E2E_).*)$/;
/**
 * The build gets these, but they say where things are or how to print, not what
 * to build. run-next.mjs always sets the two about old data itself.
 */
const NOT_COMPARED =
  /^(?:PATH|HOME|USER|LOGNAME|SHELL|TERM|TMPDIR|TMP|TEMP|COLOR|NO_COLOR|FORCE_COLOR|DEBUG_COLORS|BASELINE_BROWSER_MAPPING_IGNORE_OLD_DATA|BROWSERSLIST_IGNORE_OLD_DATA)$/i;

/** The environment a local build runs with. */
export const buildEnvironment = (env = process.env) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !WITHHELD.test(name)),
  );

const digest = (value) =>
  createHash('sha256').update(value).digest('hex').slice(0, 16);

/** Adds `name`, or every file below it, to `files`. Links are followed. */
function addFiles(root, name, files, parents = []) {
  const file = path.join(root, name);
  const link = fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink();
  const stats = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  if (link) files[`${name} (link)`] = fs.readlinkSync(file);
  if (!stats) {
    files[name] ??= 'missing';
  } else if (stats.isDirectory()) {
    const real = link ? fs.realpathSync(file) : file;
    if (parents.includes(real)) return;
    for (const entry of fs.readdirSync(file))
      if (entry !== '.cache')
        addFiles(root, `${name}/${entry}`, files, [...parents, real]);
  } else {
    files[name] = `${stats.size} ${stats.mtimeNs} ${stats.ino}`;
  }
}

function git(root, args) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  return result.status === 0 ? result.stdout : undefined;
}

/**
 * Everything a build of `root` depends on, as name and state, or undefined
 * where git cannot list the files (then no build is ever kept).
 * @returns {Record<string, string> | undefined}
 */
export function buildInputs(root, env = process.env) {
  // Tailwind reads every file that git does not ignore.
  const listed = git(root, ['ls-files', '-coz', '--exclude-standard']);
  // next.config.ts writes both into the app.
  const commit = git(root, ['rev-parse', '--short', 'HEAD']);
  const count = git(root, ['rev-list', '--count', 'HEAD']);
  if (!listed || !commit || !count) return undefined;

  const inputs = {
    'git commit': `${commit.trim()} ${count.trim()}`,
    'Node.js': `${process.version} ${process.platform} ${process.arch}`,
    folder: fs.realpathSync(root),
  };
  for (const [name, value] of Object.entries(buildEnvironment(env)))
    if (!NOT_COMPARED.test(name)) inputs[`$${name}`] = digest(value);

  const files = {};
  const dotEnv = fs.readdirSync(root).filter((name) => /^\.env/.test(name));
  for (const name of [...READ_WHOLE, 'node_modules', ...dotEnv])
    addFiles(root, name, files);
  for (const name of listed.split('\0'))
    if (name && !(name in files)) addFiles(root, name, files);
  for (const name of Object.keys(files))
    if (!NOT_INPUTS.test(name)) inputs[name] = files[name];
  return inputs;
}

/** Every file of the build, with size and time. */
function buildOutputs(root) {
  const outputs = {};
  const visit = (folder) => {
    for (const entry of fs.readdirSync(path.join(root, folder), {
      withFileTypes: true,
    })) {
      const name = `${folder}/${entry.name}`;
      if (NOT_OUTPUTS.test(name)) continue;
      if (entry.isDirectory()) {
        visit(name);
        continue;
      }
      const stats = fs.lstatSync(path.join(root, name), { bigint: true });
      outputs[name] = `${stats.size} ${stats.mtimeNs}`;
    }
  };
  if (fs.existsSync(path.join(root, '.next'))) visit('.next');
  return outputs;
}

/** The names whose state differs between two lists. */
const differences = (before, after) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (name) => before[name] !== after[name],
  );

const few = (names) =>
  `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

function readStamp(root) {
  try {
    const stamp = JSON.parse(fs.readFileSync(path.join(root, STAMP), 'utf8'));
    return stamp.format === FORMAT ? stamp : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps the finished build when it matches `inputs`, and removes what a server
 * run left in its image (databases), as a new build does.
 * @returns {string | null} why a build is needed, or null when none is
 */
export function reuseBuild(root, inputs) {
  const stamp = readStamp(root);
  if (!stamp) return 'there is no finished build';
  const changed = differences(stamp.inputs, inputs);
  if (changed.length > 0)
    return `changed since the last build: ${few(changed)}`;
  const outputs = buildOutputs(root);
  const damaged = differences(stamp.outputs, outputs);
  const left = damaged.filter((name) => !(name in stamp.outputs));
  if (left.length < damaged.length) {
    const files = damaged.filter((name) => name in stamp.outputs);
    return `the last build is no longer as it was written: ${few(files)}`;
  }
  for (const name of left) fs.rmSync(path.join(root, name), { force: true });
  return null;
}

/**
 * Marks the build in .next as unfinished until the returned function stamps it.
 * That does nothing when an input changed meanwhile or another build started.
 */
export function startBuild(root, inputs, env = process.env) {
  const run = randomUUID();
  fs.rmSync(path.join(root, STAMP), { force: true });
  fs.mkdirSync(path.dirname(path.join(root, RUN)), { recursive: true });
  fs.writeFileSync(path.join(root, RUN), run);
  return function finishBuild() {
    const now = buildInputs(root, env);
    const outputs = buildOutputs(root);
    if (!now || differences(inputs, now).length > 0) return false;
    const runFile = path.join(root, RUN);
    if (!fs.existsSync(runFile) || fs.readFileSync(runFile, 'utf8') !== run)
      return false;
    // Renamed into place, so that half a stamp never counts.
    const partial = path.join(root, `${RUN}.${run}`);
    fs.writeFileSync(
      partial,
      JSON.stringify({ format: FORMAT, inputs, outputs }),
    );
    fs.renameSync(partial, path.join(root, STAMP));
    return true;
  };
}
