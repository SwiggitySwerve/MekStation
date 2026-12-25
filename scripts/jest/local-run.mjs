/**
 * Keeps local Jest runs small. Hosted CI (the `CI` variable) is never changed:
 * no refusal, no slot, no worker limit, no memory limit.
 *
 * At most SLOTS runs work at once on this machine, whichever worktree they
 * start in. A slot is a lock on /tmp/mek-test-slot-<n>, held by the `flock`
 * command until the run and its workers end, also when they are killed. A
 * machine without `flock` (Windows, macOS) has no shared limit.
 */
import { spawnSync } from 'node:child_process';

const SLOTS = [1, 2, 3];
const SLOT_BUSY = 75;
const LOCAL_WORKERS = 3;
/** Without a limit V8 lets a worker grow past 3 GB before it cleans up. */
const LOCAL_HEAP_MB = 900;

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

/** `env` with a heap limit for a local Jest and its workers, unless it sets one. */
export function withHeapLimit(env = process.env) {
  const own = env.NODE_OPTIONS ?? '';
  if (isHosted(env) || /--max[-_]old[-_]space[-_]size/.test(own)) return env;
  return {
    ...env,
    NODE_OPTIONS: `${own} --max-old-space-size=${LOCAL_HEAP_MB}`.trim(),
  };
}

/** spawnSync of Jest that first waits for a free slot when it runs locally. */
export function spawnInSlot(command, args, spawnOptions) {
  const options = { ...spawnOptions, env: withHeapLimit(spawnOptions?.env) };
  const useSlots =
    !isHosted() &&
    !args.some((arg) => HOLDS_NO_SLOT.test(arg)) &&
    spawnSync('flock', ['--version'], { stdio: 'ignore' }).status === 0;
  if (!useSlots) return spawnSync(command, args, options);
  for (let waited = 0; ; waited += 1) {
    for (const slot of SLOTS) {
      const result = spawnSync(
        'flock',
        [
          '--nonblock',
          '--conflict-exit-code',
          String(SLOT_BUSY),
          `/tmp/mek-test-slot-${slot}`,
          command,
          ...args,
        ],
        options,
      );
      if (result.status !== SLOT_BUSY) return result;
    }
    if (waited === 0)
      console.log(
        `Waiting: ${SLOTS.length} test runs already work on this machine.`,
      );
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
}
