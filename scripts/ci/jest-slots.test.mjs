import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const MODULE = new URL('../jest/local-run.mjs', import.meta.url).href;
const skip =
  spawnSync('flock', ['--version']).status === 0
    ? false
    : 'this machine has no flock, so it has no slots';

/** Waits until `check` gives something, and fails when it never does. */
async function until(check) {
  for (let tries = 0; tries < 1000; tries += 1) {
    const value = check();
    if (value) return value;
    await sleep(10);
  }
  throw new Error(`Never happened: ${check}`);
}

/** Slot files of its own, so that no test takes a real slot of this machine. */
function setUp(t, count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-slots-'));
  const log = path.join(dir, 'log');
  fs.writeFileSync(log, '');
  const files = Array.from({ length: count }, (_, i) =>
    path.join(dir, `slot-${i}`),
  );
  const children = [];
  t.after(() => {
    for (const child of children) child.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const start = (command, args) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
    children.push(child);
    child.text = '';
    child.stdout.on('data', (data) => (child.text += data));
    child.ended = new Promise((resolve) =>
      child.on('close', (code, signal) => resolve(code ?? signal)),
    );
    return child;
  };
  return {
    files,
    lines: () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean),
    isFree: (file) =>
      spawnSync('flock', ['--nonblock', file, 'true']).status === 0,
    /** Holds `file` until its input closes. */
    async hold(file) {
      const child = start('flock', [file, 'sh', '-c', 'echo held; cat']);
      await until(() => child.text.includes('held'));
      return async () => {
        child.stdin.end();
        await child.ended;
      };
    },
    /** A launcher whose command logs `name` and its pid, then runs `code`. */
    launch(name, code = '') {
      const command = `require('node:fs').appendFileSync(${JSON.stringify(log)}, '${name} ' + process.pid + '\\n'); ${code}`;
      return start(process.execPath, [
        '--input-type=module',
        '-e',
        `import { runInFreeSlot } from ${JSON.stringify(MODULE)};
         const { status } = runInFreeSlot(${JSON.stringify(files)}, process.execPath, ['-e', ${JSON.stringify(command)}], { stdio: 'inherit' });
         process.exitCode = status;`,
      ]);
    },
    /** Whether something waits in the kernel's queue for `file`. */
    isQueued(file) {
      const inode = fs.statSync(file).ino;
      return fs
        .readFileSync('/proc/locks', 'utf8')
        .split('\n')
        .some((line) => line.includes('->') && line.includes(`:${inode} `));
    },
  };
}

const options = { skip, timeout: 30_000 };

test('a command runs once, whatever its exit code', options, async (t) => {
  const { launch, lines } = setUp(t, 2);
  // 75 is also what the launcher's own `flock` says about a busy slot.
  for (const code of [0, 1, 75, 255]) {
    const run = launch(`exit-${code}`, `process.exitCode = ${code}`);
    assert.equal(await run.ended, code);
    assert.equal(run.text, '');
  }
  const killed = launch('killed', `process.kill(process.pid, 'SIGKILL')`);
  assert.equal(await killed.ended, 128 + 9);
  assert.deepEqual(
    lines().map((line) => line.split(' ')[0]),
    ['exit-0', 'exit-1', 'exit-75', 'exit-255', 'killed'],
  );
});

for (const freed of [0, 1, 2])
  test(
    `a waiting run is next in line for slot ${freed + 1}`,
    options,
    async (t) => {
      const { files, hold, launch, lines, isQueued, isFree } = setUp(t, 3);
      const release = [];
      for (const file of files) release.push(await hold(file));
      const first = launch('first');
      await until(() => first.text);
      assert.equal(
        first.text,
        'Waiting: 3 test runs already work on this machine.\n',
      );
      await until(() => isQueued(files[freed]));
      // Asks later, for the same slot. A run that only looks now and then loses to it.
      const later = hold(files[freed]).then(async (end) => {
        assert.equal(lines().length, 1);
        await end();
      });
      await sleep(100);
      assert.deepEqual(lines(), []);
      await release[freed]();
      await later;
      assert.equal(await first.ended, 0);
      assert.ok(isFree(files[freed]));
      await until(() => !files.some(isQueued));
    },
  );

test(
  'a run keeps one slot, also when several were free',
  options,
  async (t) => {
    const { files, hold, launch, lines, isFree } = setUp(t, 3);
    const release = [];
    for (const file of files) release.push(await hold(file));
    const run = launch('run', 'process.stdin.resume()');
    await until(() => run.text);
    await Promise.all(release.map((end) => end()));
    await until(() => lines().length);
    assert.equal(files.filter(isFree).length, 2);
    run.stdin.end();
    assert.equal(await run.ended, 0);
    assert.equal(files.filter(isFree).length, 3);
  },
);

test(
  'the slot stays taken when only the launcher is killed',
  options,
  async (t) => {
    const { files, launch, lines, isFree } = setUp(t, 1);
    // Not stdin: that ends with the launcher, and the run with it.
    const run = launch('run', 'setTimeout(() => {}, 60_000)');
    const [line] = await until(() => lines().length && lines());
    run.kill('SIGKILL');
    await new Promise((resolve) => run.on('exit', resolve));
    const free = isFree(files[0]);
    process.kill(Number(line.split(' ')[1]), 'SIGKILL');
    assert.equal(free, false);
    await until(() => isFree(files[0]));
  },
);

for (const shellToo of [false, true])
  test(
    `a killed waiting run ${shellToo ? 'and its shell leave' : 'leaves'} nothing behind`,
    options,
    async (t) => {
      const { files, hold, launch, lines, isQueued, isFree } = setUp(t, 2);
      const release = [await hold(files[0]), await hold(files[1])];
      const run = launch('run');
      await until(() => files.every(isQueued));
      if (shellToo) spawnSync('pkill', ['-KILL', '-P', String(run.pid)]);
      run.kill('SIGKILL');
      await run.ended;
      // One at a time: what is left must not keep the first while it waits for the second.
      for (const [i, end] of release.entries()) {
        await end();
        await until(() => isFree(files[i]));
      }
      assert.deepEqual(lines(), []);
    },
  );
