import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import { buildLaneInvocations } from '../jest/run-jest-lane.mjs';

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

test('corpus with no extras keeps its args unchanged', () => {
  const plan = buildLaneInvocations('corpus', []);
  assert.deepEqual(
    plan.invocations.map((i) => i.args),
    [['jest', '--selectProjects', 'corpus', '--watchAll=false']],
  );
});

test('perf-sensitive refuses any extra argument with exit 2', () => {
  const plan = buildLaneInvocations('perf-sensitive', ['--maxWorkers=3']);
  assert.equal(plan.invocations, undefined);
  assert.equal(plan.exitCode, 2);
  assert.equal(
    plan.error,
    'perf-sensitive runs fixed files --runInBand; extra arguments are not supported: --maxWorkers=3',
  );
});

test('perf-sensitive with no extras runs one invocation per isolated path', () => {
  const plan = buildLaneInvocations('perf-sensitive', []);
  assert.deepEqual(plan.env, { SIMULATION_PERF_ASSERTIONS: 'true' });
  assert.equal(plan.invocations.length, 12);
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
      `Unknown Jest lane "${lane ?? ''}". Expected one of: engine, play, server, web, stable, corpus, perf-sensitive`,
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
