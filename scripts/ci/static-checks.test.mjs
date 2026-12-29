import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { GATES } from './ci-changes.mjs';
import {
  STATIC_CHECKS,
  runChecks,
  selectChecks,
  summaryTable,
} from './static-checks.mjs';

const script = fileURLToPath(new URL('./static-checks.mjs', import.meta.url));
const allGates = (value) =>
  Object.fromEntries(GATES.map((gate) => [gate, value]));

test('check names are unique and every gate is one change detection decides', () => {
  const names = STATIC_CHECKS.map(({ name }) => name);
  assert.equal(new Set(names).size, names.length);
  for (const { name, gates = [] } of STATIC_CHECKS)
    for (const gate of gates) assert.ok(GATES.includes(gate), name);
});

test('every Node test file is run by a check', () => {
  const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const commands = STATIC_CHECKS.flatMap(({ run }) => run).map((command) =>
    command.replace(/^npm run (\S+)$/, (all, name) => scripts[name] ?? all),
  );
  const run = new Set(
    commands
      .filter((command) => command.startsWith('node --test '))
      .flatMap((command) => command.split(/\s+/).slice(2))
      .flatMap((pattern) => fs.globSync(pattern)),
  );
  const files = execFileSync('git', ['ls-files', '*.test.mjs'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file && fs.existsSync(file));
  assert.ok(files.length > 50);
  assert.deepEqual(
    files.filter((file) => !run.has(file)),
    [],
  );
});

test('a gate skips its check only on an explicit false; a missing value fails', () => {
  const names = (options) =>
    selectChecks(STATIC_CHECKS, options).map(({ name }) => name);
  assert.equal(names({}).length, STATIC_CHECKS.length);
  assert.equal(names({ gates: allGates('true') }).length, STATIC_CHECKS.length);
  assert.deepEqual(
    names({ gates: allGates('false') }),
    STATIC_CHECKS.filter(({ gates }) => !gates).map(({ name }) => name),
  );
  for (const gates of [{}, { ...allGates('true'), code: '' }])
    assert.throws(() => names({ gates }), /gate \w+ has no value/);
  assert.throws(() => names({ only: ['Lintt'] }), /Unknown static check/);
});

test('a failed check fails the run without stopping the others', async () => {
  const checks = [
    { name: 'bad', run: ['echo broken', 'exit 3', 'echo unreachable'] },
    { name: 'also bad', run: ['false', 'echo unreachable'] },
    { name: 'killed', run: ['kill -9 $$'] },
    {
      name: 'good',
      run: ['sleep 0.2', 'echo "$FROM_CHECK"'],
      env: { FROM_CHECK: 'fine' },
    },
  ];
  const results = await runChecks(checks, { jobs: 2 });
  const by = Object.fromEntries(results.map((r) => [r.name, r]));
  assert.equal(results.length, checks.length);
  assert.equal(by.bad.code, 3);
  assert.match(by.bad.log, /broken/);
  assert.doesNotMatch(by.bad.log, /unreachable/);
  assert.equal(by['also bad'].code, 1);
  assert.equal(by.killed.code, 1);
  assert.equal(by.good.code, 0);
  assert.match(by.good.log, /fine/);
  assert.match(summaryTable(results), /\| bad \| \*\*failed\*\* \(exit 3\)/);
});

test('checks run side by side, and `after` waits even for a failure', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'static-checks-'));
  try {
    // Each of the pair ends only once the other has started.
    const meet = (own, other) => [
      `touch ${own}`,
      `for _ in $(seq 100); do [ -f ${other} ] && exit 0; sleep 0.05; done; exit 1`,
    ];
    const results = await runChecks(
      [
        { name: 'one', run: meet('one', 'two') },
        { name: 'two', run: meet('two', 'one') },
        { name: 'first', run: ['sleep 0.3; touch first; exit 5'] },
        { name: 'second', run: ['test -f first'], after: 'first', seconds: 99 },
        { name: 'alone', run: ['true'], after: 'not in this run' },
      ],
      { jobs: 5, cwd: dir },
    );
    assert.deepEqual(
      Object.fromEntries(results.map(({ name, code }) => [name, code])),
      { one: 0, two: 0, first: 5, second: 0, alone: 0 },
    );
    await assert.rejects(
      runChecks([
        { name: 'a', run: ['true'], after: 'b' },
        { name: 'b', run: ['true'], after: 'a' },
      ]),
      /wait for each other/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Copies the script with a planted list: the real command line and output. */
function plantCli(dir, checks) {
  const source = fs.readFileSync(script, 'utf8');
  const planted = source.replace(
    /export const STATIC_CHECKS = \[[\s\S]*?\n\];/,
    () => `export const STATIC_CHECKS = ${JSON.stringify(checks)};`,
  );
  assert.notEqual(planted, source);
  const file = path.join(dir, 'scripts/ci/static-checks.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, planted);
  return file;
}

test('locally a failed check prints its log once, while other checks still run', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'static-checks-cli-'));
  try {
    const file = plantCli(dir, [
      { name: 'Planted failure', run: ["printf 'the %s\\n' cause; exit 4"] },
      {
        // Passes only if this test saw the cause before this check ended.
        name: 'Planted wait',
        run: [
          'for _ in $(seq 200); do [ -f seen ] && exit 0; sleep 0.05; done; exit 1',
        ],
      },
    ]);
    const child = spawn(process.execPath, [file], {
      env: {
        ...process.env,
        GITHUB_ACTIONS: '',
        GITHUB_STEP_SUMMARY: '',
        CI_GATES: '',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (text) => {
      output += text;
      if (output.includes('the cause\n'))
        fs.writeFileSync(path.join(dir, 'seen'), '');
    });
    const status = await new Promise((resolve) => child.once('close', resolve));
    assert.equal(status, 1);
    assert.match(output, /^PASS Planted wait/m);
    for (const once of [
      'FAIL Planted failure',
      '===== FAILED: Planted failure (exit 4) =====\n$ printf ',
      'the cause\n',
    ])
      assert.equal(output.split(once).length, 2, once);
    assert.match(output, /\n1 of 2 static checks failed: Planted failure\n$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('on GitHub a failed check exits 1, prints its log and is named in an annotation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'static-checks-cli-'));
  try {
    const file = plantCli(dir, [
      { name: 'Planted: failure', run: ['echo the cause; exit 4'] },
      {
        name: 'Planted pass',
        run: ['echo all good'],
        after: 'Planted: failure',
      },
    ]);
    const run = (...args) =>
      spawnSync(process.execPath, [file, ...args], {
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_ACTIONS: 'true',
          GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'),
          CI_GATES: '',
        },
      });
    const failed = run();
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(failed.stdout, /===== FAILED: Planted: failure \(exit 4\)/);
    assert.match(failed.stdout, /the cause/);
    // Once, and below the folded logs of the checks that passed.
    assert.equal(failed.stdout.split('===== FAILED').length, 2);
    assert.match(failed.stdout, /::endgroup::[\s\S]*===== FAILED/);
    assert.match(
      failed.stdout,
      /^::error title=Static check failed%3A Planted%3A failure::/m,
    );
    assert.match(
      failed.stdout,
      /1 of 2 static checks failed: Planted: failure/,
    );
    assert.match(
      fs.readFileSync(path.join(dir, 'summary.md'), 'utf8'),
      /Planted: failure \| \*\*failed\*\*/,
    );
    const passed = run('--only', 'Planted pass');
    assert.equal(passed.status, 0, passed.stderr);
    assert.doesNotMatch(passed.stdout, /::error/);
    assert.equal(run('--only', 'Nothing').status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
