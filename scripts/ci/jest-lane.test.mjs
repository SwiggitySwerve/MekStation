import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import {
  bareRunRefusal,
  CHECKED_ENV,
  runsEveryFile,
  withFewWorkers,
} from '../jest/local-run.mjs';
import {
  buildLaneInvocations,
  wholeRunRefusal,
} from '../jest/run-jest-lane.mjs';
import { planLocalRun } from '../playwright/local-flows.mjs';

const script = fileURLToPath(
  new URL('../jest/run-jest-lane.mjs', import.meta.url),
);

const perfBaseArgs = [
  'jest',
  '--selectProjects',
  'unit',
  '--watchAll=false',
  '--runInBand',
  '--runTestsByPath',
];

test('each package has a lane and an npm command that only set TEST_PACKAGE', () => {
  const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  for (const name of ['engine', 'play', 'server', 'web']) {
    const plan = buildLaneInvocations(name, ['--listTests']);
    assert.deepEqual(plan.env, { TEST_PACKAGE: name });
    assert.deepEqual(plan.invocations, [
      { args: ['jest', '--watchAll=false', '--listTests'] },
    ]);
    assert.equal(
      scripts[`test:${name}`],
      `node scripts/jest/run-jest-lane.mjs ${name}`,
    );
  }
});

test('corpus forwards --maxWorkers after its own args', () => {
  const plan = buildLaneInvocations('corpus', ['--maxWorkers=3']);
  assert.deepEqual(plan.env, { JEST_SPLIT_CORPUS: 'true' });
  assert.deepEqual(
    plan.invocations.map((i) => i.args),
    [
      [
        'jest',
        '--selectProjects',
        'corpus',
        '--watchAll=false',
        '--maxWorkers=3',
      ],
    ],
  );
});

test('stable forwards a test path and -t name in order', () => {
  const plan = buildLaneInvocations('stable', [
    'src/foo.test.ts',
    '-t',
    'some name',
  ]);
  assert.deepEqual(plan.env, { JEST_EXCLUDE_PERF_SENSITIVE: 'true' });
  assert.deepEqual(
    plan.invocations.map((i) => i.args),
    [['jest', '--watchAll=false', 'src/foo.test.ts', '-t', 'some name']],
  );
});

test('perf-sensitive with no extras runs one invocation per isolated path', () => {
  const plan = buildLaneInvocations('perf-sensitive', []);
  assert.deepEqual(plan.env, { SIMULATION_PERF_ASSERTIONS: 'true' });
  assert.equal(plan.invocations.length, 11);
  for (const { label, args } of plan.invocations) {
    assert.deepEqual(args, [...perfBaseArgs, label]);
  }
  assert.equal(
    plan.invocations[0].label,
    'packages/engine/src/simulation/__tests__/simulation.test.ts',
  );
  assert.equal(
    plan.invocations.at(-1).label,
    'packages/server/src/lib/replay-library/__tests__/storedBvRepair.cost.test.ts',
  );
});

test('an unknown lane keeps its error and exit 1', () => {
  for (const lane of ['nope', undefined]) {
    const plan = buildLaneInvocations(lane, []);
    assert.equal(plan.exitCode, 1);
    assert.equal(
      plan.error,
      `Unknown Jest lane "${lane ?? ''}". Expected one of: engine, play, server, web, all, stable, corpus, perf-sensitive`,
    );
  }
});

// Spawns node (not Jest): the refusal happens before any Jest process starts.
test('the CLI exits 2 for perf-sensitive plus an extra arg', () => {
  const result = spawnSync(
    process.execPath,
    [script, 'perf-sensitive', '--foo'],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 2);
  assert.match(
    result.stderr,
    /perf-sensitive runs fixed files --runInBand; extra arguments are not supported: --foo/,
  );
  assert.equal(result.stdout, '');
});

// JEST_EXCLUDE_PERF_SENSITIVE keeps these files (or their budgets) out of the
// PR unit shards and the Nightly coverage job, so each must run in a PR Checks
// perf step or its budgets run in no CI lane at all.
test('every perf-sensitive lane file runs in a PR Checks Simulation perf step', () => {
  const workflow = parse(
    fs.readFileSync('.github/workflows/pr-checks.yml', 'utf8'),
  );
  const perfSteps = workflow.jobs['simulation-checks'].steps.filter((step) =>
    [
      'Run CI-sized perf-sensitive simulation tests',
      'Run simulation wall-clock budgets',
    ].includes(step.name),
  );
  assert.equal(perfSteps.length, 2);
  for (const step of perfSteps) {
    assert.equal(step.env.JEST_EXCLUDE_PERF_SENSITIVE, undefined, step.name);
  }
  const listed = new Set(perfSteps.flatMap((step) => step.run.split(/\s+/)));
  const missing = buildLaneInvocations('perf-sensitive', [])
    .invocations.map(({ label }) => label)
    .filter((file) => !listed.has(file));
  assert.deepEqual(missing, []);
});

// The rest of the lane keeps running in the shards (env-gated budgets only),
// so pin the exact lane files the exclusion patterns remove: a dropped pattern
// sends a file back into a unit shard, and a broadened one pulls another lane
// file's functional tests out of the shards.
test('perf-sensitive.js excludes exactly these lane files from the shards', () => {
  const { perfSensitiveTestPatterns } = createRequire(import.meta.url)(
    '../../config/jest/perf-sensitive.js',
  );
  const patterns = perfSensitiveTestPatterns.map((p) => new RegExp(p));
  const excluded = buildLaneInvocations('perf-sensitive', [])
    .invocations.map(({ label }) => label)
    .filter((file) => patterns.some((p) => p.test(file)));
  assert.deepEqual(excluded, [
    'packages/engine/src/simulation/__tests__/integration.test.ts',
    'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts',
    'packages/engine/src/simulation/__tests__/swarm-pilot-skills-batch.test.ts',
    'packages/engine/src/simulation/__tests__/swarm-throughput.test.ts',
    'src/components/gameplay/__tests__/perfBudgets.test.tsx',
    'packages/server/src/lib/replay-library/__tests__/storedBvRepair.cost.test.ts',
  ]);
});

test('a whole package or everything needs --all on a local machine only', () => {
  const local = {};
  assert.match(
    wholeRunRefusal('engine', [], local),
    /every test of engine\. Nothing ran\.[\s\S]*melee [\s\S]*--all/,
  );
  // A name filter or a worker limit still loads every file.
  assert.ok(wholeRunRefusal('all', ['-t', 'some name', '--ci'], local));
  assert.ok(wholeRunRefusal('stable', ['--maxWorkers', '3'], local));
  for (const [lane, args] of [
    ['engine', ['melee']],
    ['web', ['src/foo.test.ts']],
    ['all', ['--listTests']],
    ['all', ['--all']],
    ['corpus', []],
    ['perf-sensitive', []],
  ])
    assert.equal(wholeRunRefusal(lane, args, local), null, lane);
  assert.equal(wholeRunRefusal('all', [], { CI: 'true' }), null);
});

test('a local run gets a worker limit unless it names one', () => {
  assert.deepEqual(withFewWorkers(['jest']), ['jest', '--maxWorkers=3']);
  for (const own of ['--maxWorkers=8', '--runInBand', '-i', '-w'])
    assert.deepEqual(withFewWorkers(['jest', own]), ['jest', own]);
});

test('every browser test needs --all on a local machine only', () => {
  assert.match(planLocalRun(['test', '--headed'], false).refusal, /every/);
  assert.ok(planLocalRun(['test', '--workers', '1'], false).refusal);
  assert.deepEqual(planLocalRun(['test', '--all'], false).args, ['test']);
  for (const args of [
    ['test', 'e2e/x.spec.ts'],
    ['test', '--project=flow-audit'],
    ['test', '--grep', '@smoke'],
    ['show-report'],
  ])
    assert.deepEqual(planLocalRun(args, false), { args });
  assert.deepEqual(planLocalRun(['test', '--headed'], true).args, [
    'test',
    '--headed',
  ]);
});

test("an option's value is not taken for a named spec", () => {
  for (const option of [
    '-G',
    '--grep-invert',
    '--test-list-invert',
    '--add-reporter',
    '--browser',
    '--tsconfig',
    '--last-failed-file',
    '--run-agents',
    '--update-source-method',
    '--debug',
    '--shuffle',
    '-u',
    '--update-snapshots',
  ])
    assert.ok(planLocalRun(['test', option, 'value'], false).refusal, option);
  // Either of these opens UI mode, which runs no test by itself.
  for (const option of ['--ui-host', '--ui-port'])
    assert.deepEqual(planLocalRun(['test', option, '0'], false), {
      args: ['test', option, '0'],
    });
});

test('--flow becomes the specs of that flow', () => {
  assert.deepEqual(
    planLocalRun(['test', '--flow', 'designer-journey'], false),
    {
      args: ['test', 'e2e/designer-journey.spec.ts', '--workers=2'],
    },
  );
  assert.match(planLocalRun(['test', '--flow', 'nope'], false).refusal, /nope/);
});

test('words after --selectProjects name projects, not files', () => {
  for (const args of [
    ['--selectProjects', 'unit', 'src/foo.test.ts'],
    ['--selectProjects=unit', 'src/foo.test.ts'],
    ['--ignoreProjects', 'a11y', 'src/foo.test.ts'],
  ])
    assert.equal(runsEveryFile(args), true, args.join(' '));
  for (const args of [
    ['src/foo.test.ts', '--selectProjects', 'unit', '--silent'],
    ['--selectProjects', 'unit', '--runTestsByPath', 'src/foo.test.ts'],
  ])
    assert.equal(runsEveryFile(args), false, args.join(' '));
});

test('a bare Jest run is refused only when a person starts the Jest CLI', () => {
  const cli = (...args) => ['node', '/r/node_modules/.bin/jest', ...args];
  for (const argv of [
    cli(),
    cli('--selectProjects', 'unit', 'src/foo.test.ts'),
    ['node', '/r/node_modules/jest/bin/jest.js', '-t', 'name'],
  ])
    assert.match(
      bareRunRefusal(argv, {}),
      /npm run test:changed/,
      argv.join(' '),
    );
  for (const argv of [
    cli('src/foo.test.ts'),
    cli('--findRelatedTests', 'src/foo.ts'),
    cli('--listTests'),
    cli('--showConfig'),
    cli('--watch'),
    cli('--all'),
    cli('--config', 'config/jest/family-library.config.js'),
    cli('-c=other.config.js'),
    // A worker, Stryker or a tool that only reads the config.
    ['node', '/r/node_modules/jest-worker/build/processChild.js'],
    ['node', '/r/node_modules/.bin/stryker', 'run'],
  ])
    assert.equal(bareRunRefusal(argv, {}), null, argv.join(' '));
  assert.equal(bareRunRefusal(cli(), { CI: 'true' }), null);
  assert.equal(bareRunRefusal(cli(), { [CHECKED_ENV]: '1' }), null);
});

test('jest.config.js refuses the bare run', () => {
  const env = { ...process.env };
  delete env.CI;
  delete env[CHECKED_ENV];
  // A project that does not exist runs nothing, also without the check.
  const result = spawnSync(
    process.execPath,
    ['node_modules/jest/bin/jest.js', '--selectProjects', 'no-such-project'],
    { cwd: fileURLToPath(new URL('../../', import.meta.url)), env },
  );
  assert.equal(result.status, 1);
  assert.match(String(result.stderr), /npm run test:changed/);
});

// Says how it was started, then ends as FAKE_JEST_END asks.
const FAKE_JEST = `
  const { argv, env, execPath } = process;
  console.log(JSON.stringify({
    args: argv.slice(2), cwd: process.cwd(), execPath,
    checked: env.${CHECKED_ENV}, heap: env.NODE_OPTIONS, lane: env.TEST_PACKAGE,
  }));
  const end = env.FAKE_JEST_END ?? '0';
  if (end.startsWith('SIG')) process.kill(process.pid, end);
  else process.exitCode = Number(end);
`;

/**
 * Runs a lane in a copy of the scripts, in a folder with a space in its name.
 * `PATH` is empty: no npx can start, and the run takes no slot of this machine.
 */
function runLane(t, args, { env = {}, installed = true } = {}) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'mek lane ')),
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const part of ['scripts/jest', 'config/jest'])
    fs.cpSync(part, path.join(dir, part), { recursive: true });
  if (installed) {
    const bin = path.join(dir, 'node_modules/jest/bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'jest.js'), FAKE_JEST);
  }
  const result = spawnSync(
    process.execPath,
    [path.join(dir, 'scripts/jest/run-jest-lane.mjs'), ...args],
    { cwd: dir, env: { PATH: '', ...env }, encoding: 'utf8' },
  );
  return { ...result, dir };
}

test('a lane starts the installed Jest itself, with every argument unchanged', (t) => {
  const odd = [
    'src/a b.test.ts',
    '-t',
    `it's "$HOME" & * | done`,
    '',
    '--',
    'é',
  ];
  const run = runLane(t, ['engine', ...odd]);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {
    args: ['--watchAll=false', ...odd, '--maxWorkers=3'],
    cwd: run.dir,
    execPath: process.execPath,
    checked: '1',
    heap: '--max-old-space-size=1500',
    lane: 'engine',
  });
});

test('a lane fails when Jest fails or is killed', (t) => {
  for (const [end, status] of [
    ['7', 7],
    ['SIGKILL', 1],
  ])
    assert.equal(
      runLane(t, ['corpus'], { env: { FAKE_JEST_END: end } }).status,
      status,
      end,
    );
});

test('without an installed Jest a lane fails and names it', (t) => {
  const run = runLane(t, ['corpus'], { installed: false });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Cannot find module 'jest\/bin\/jest'/);
  assert.equal(run.stdout, '');
});
