/**
 * Keeps local Jest runs small. Hosted CI (the `CI` variable) is never changed:
 * no refusal, no slot, no worker limit, no memory limit.
 *
 * At most SLOTS runs work at once on this machine, whichever worktree they
 * start in. A slot is a lock on /tmp/mek-test-slot-<n>. This process and the
 * run share its open file, so the lock lasts until both have ended, also when
 * one is killed. A machine without `flock` (Windows, macOS) has no shared limit.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, constants as fsConstants, openSync } from 'node:fs';
import { constants as osConstants } from 'node:os';

const SLOT_FILES = [1, 2, 3].map((slot) => `/tmp/mek-test-slot-${slot}`);
const SLOT_BUSY = 75;
const LOCAL_WORKERS = 3;
/** Without a limit V8 lets a worker grow past 3 GB before it cleans up. */
const LOCAL_HEAP_MB = 1500;
/** Sets another limit in MB; 0 is none. */
const HEAP_ENV = 'MEK_JEST_HEAP_MB';

/** Jest options whose value is the next argument, so that is not a file. */
const TAKES_VALUE =
  /^(?:-[tcwm]|--(?:testNamePattern|maxWorkers|config|shard|testTimeout|outputFile|reporters|seed|cacheDirectory|maxConcurrency|workerIdleMemoryLimit))$/;
/** Jest takes every word after these, up to the next option, as a project name. */
const TAKES_NAMES = /^--(?:selectProjects|ignoreProjects)(?:=.*)?$/;
/** Options that pick files themselves, or run no test at all. */
const PICKS_FILES =
  /^(?:-o|--(?:onlyChanged|onlyFailures|changedSince|lastCommit|findRelatedTests|watch|listTests|showConfig|help|version|clearCache|testPathPatterns?)(?:=.*)?)$/;
/** Runs nothing, or waits for a person between runs. */
const HOLDS_NO_SLOT = /^--(?:listTests|watch|watchAll)$/;
const SETS_WORKERS = /^(?:-w|-i|--runInBand|--maxWorkers(?:=.*)?)$/;

export const isHosted = (env = process.env) =>
  Boolean(env.CI) && env.CI !== 'false';

/** Whether these Jest arguments leave every file in: no path and no picker. */
export function runsEveryFile(args) {
  let names = false;
  return !args.some((arg, i) => {
    if (!arg.startsWith('-'))
      return !names && !TAKES_VALUE.test(args[i - 1] ?? '');
    names = TAKES_NAMES.test(arg);
    return PICKS_FILES.test(arg);
  });
}

/** The Jest command, as opposed to a worker or a tool that loads the config. */
const JEST_CLI = /[\\/](?:\.bin[\\/]jest|jest(?:-cli)?[\\/]bin[\\/]jest\.js)$/;
/** Another config picks its own files; `--all` says that everything is meant. */
const CHOSEN = /^(?:--all|(?:-c|--config)(?:=.*)?)$/;

/** Set by a script that has already decided that its Jest run may start. */
export const CHECKED_ENV = 'MEK_JEST_CHECKED';

/**
 * Why `npx jest` with these `process.argv` may not start, or null. Only a
 * local run of the Jest command that leaves every file in is refused.
 */
export function bareRunRefusal(argv, env = process.env) {
  const [, command = '', ...args] = argv;
  const allowed =
    !JEST_CLI.test(command) ||
    isHosted(env) ||
    env[CHECKED_ENV] ||
    args.some((arg) => CHOSEN.test(arg)) ||
    !runsEveryFile(args);
  if (allowed) return null;
  return [
    'This would run every test. Nothing ran.',
    'Tests of what you changed: npm run test:changed',
    'Or name test files before any --selectProjects. All of them: npm test -- --all',
  ].join('\n');
}

/** `args` with a worker limit, unless they already set one. */
export const withFewWorkers = (args) =>
  args.some((arg) => SETS_WORKERS.test(arg))
    ? args
    : [...args, `--maxWorkers=${LOCAL_WORKERS}`];

const heapLimit = (env) => Number(env[HEAP_ENV] || LOCAL_HEAP_MB);

/** Whether this file limits the heap: not on hosted CI, nor over a limit in NODE_OPTIONS. */
const limitsHeap = (env) =>
  !isHosted(env) &&
  heapLimit(env) > 0 &&
  !/--max[-_]old[-_]space[-_]size/.test(env.NODE_OPTIONS ?? '');

/** `env` with the heap limit for a local Jest and its workers. */
export function withHeapLimit(env = process.env) {
  if (!limitsHeap(env)) return env;
  const limit = `--max-old-space-size=${heapLimit(env)}`;
  return { ...env, NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} ${limit}`.trim() };
}

/** What a failed local run says about the limit, or null when it had none. */
export function heapLimitHint(env = process.env) {
  if (!limitsHeap(env)) return null;
  return `If a test above ran out of memory, that is the local limit of ${heapLimit(env)} MB for each Jest process, not a broken test: ${HEAP_ENV}=4000 raises it, 0 removes it.`;
}

/** spawnSync of Jest that first waits for a free slot when it runs locally. */
export function spawnInSlot(command, args, options) {
  const env = options?.env ?? process.env;
  const result = spawnWhenFree(command, args, {
    ...options,
    env: withHeapLimit(env),
  });
  const hint = heapLimitHint(env);
  if (result.status !== 0 && hint) console.error(hint);
  return result;
}

function spawnWhenFree(command, args, options) {
  const useSlots =
    !isHosted() &&
    !args.some((arg) => HOLDS_NO_SLOT.test(arg)) &&
    spawnSync('flock', ['--version'], { stdio: 'ignore' }).status === 0;
  return useSlots
    ? runInFreeSlot(SLOT_FILES, command, args, options)
    : spawnSync(command, args, options);
}

/**
 * spawnSync of `command` while it holds the lock on one of `files`. A command
 * that a signal ends has status 128 + signal, as in a shell.
 */
export function runInFreeSlot(files, command, args, options) {
  const slot = takeSlot(files);
  try {
    const { stdio } = options;
    const own = Array.isArray(stdio) ? stdio : [stdio, stdio, stdio];
    const result = spawnSync(command, args, {
      ...options,
      stdio: [...own, slot],
    });
    if (!result.signal) return result;
    return { ...result, status: 128 + osConstants.signals[result.signal] };
  } finally {
    closeSync(slot);
  }
}

/** Waits for a free slot and returns its open file, which holds the lock. */
function takeSlot(files) {
  const { O_RDONLY, O_CREAT } = fsConstants;
  const slots = files.map((file) => openSync(file, O_RDONLY | O_CREAT, 0o666));
  let taken;
  try {
    for (let waited = false; ; waited = true) {
      taken = slots.find(tryLock);
      if (taken !== undefined) return taken;
      if (!waited)
        console.log(
          `Waiting: ${slots.length} test runs already work on this machine.`,
        );
      waitForAny(slots);
    }
  } finally {
    // Also gives back a second slot that came free during the wait.
    for (const slot of slots) if (slot !== taken) closeSync(slot);
  }
}

/** Locks the open file `slot` unless another run has it. */
function tryLock(slot) {
  const { status, error } = spawnSync(
    'flock',
    ['--nonblock', '--conflict-exit-code', String(SLOT_BUSY), '3'],
    { stdio: ['ignore', 'inherit', 'inherit', slot] },
  );
  if (status === 0) return true;
  if (status === SLOT_BUSY) return false;
  throw error ?? new Error(`flock could not lock a test slot: exit ${status}`);
}

/**
 * Queues for all `slots` at once, without polling, until this process has the
 * lock on one or more. Each `flock` gets only its own slot (file 3 and up): one
 * that is left over after a kill must not keep another slot locked.
 */
function waitForAny(slots) {
  const files = slots.map((_, i) => i + 3);
  const script = [
    `trap 'kill $(jobs -p)' EXIT`,
    ...files.map((file) => {
      const others = files.filter((other) => other !== file);
      return `flock ${file} ${others.map((other) => `${other}>&-`).join(' ')} &`;
    }),
    'wait -n',
  ].join('\n');
  const { status } = spawnSync('bash', ['-c', script], {
    stdio: ['ignore', 'ignore', 'ignore', ...slots],
  });
  // Without a bash that can do this, look again after a second.
  if (status !== 0)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
}
