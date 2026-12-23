import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import {
  CI_SUITES,
  parseInvocation,
  planShards,
  suitesForDataSpecs,
} from './ci-e2e-plan.mjs';
import {
  decodeChangedPaths,
  changedUnitFiles,
  refsForFiles,
  specsForChangedUnits,
} from './unit-spec-refs.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tripodDir = 'public/data/units/battlemechs/6-dark-age/';
const tripodFiles = [
  "experimental/'Scout Tripod' R-H3L-1X.json",
  ...['Zeus', 'Hera', 'Hades', 'Aphrodite', 'Hephaestus', 'Apollo'].map(
    (name, i) =>
      `experimental/Ares ARS-V1${i ? 'ABCDE'[i - 1] : ''} ${name}.json`,
  ),
  'experimental/Poseidon PSD-V2.json',
  'experimental/Triskelion TRK-4V.json',
  "standard/'Battle Tripod' R-H3L-2X.json",
  "standard/'Harvester Tripod' R-H3L-3X.json",
].map((file) => tripodDir + file);

test('#3305 replay selects crew-roster directly and through its fixture', () => {
  assert.equal(tripodFiles.length, 11);
  const report = refsForFiles(root, tripodFiles);
  assert.deepEqual(report.specs, ['e2e/customizer-mech-crew-roster.spec.ts']);
  const poseidon = report.units.find(({ id }) => id === 'poseidon-psd-v2');
  for (const file of [
    'e2e/customizer-mech-crew-roster.spec.ts',
    'e2e/fixtures/mech-crew-save-losses.json',
  ])
    assert.ok(
      poseidon.hits.some((hit) => hit.file === file),
      file,
    );
  const text = new Map([
    [
      'e2e/fixtures/mech-crew-save-losses.json',
      fs.readFileSync(
        path.join(root, 'e2e/fixtures/mech-crew-save-losses.json'),
        'utf8',
      ),
    ],
    [
      'e2e/customizer-mech-crew-roster.spec.ts',
      "import cases from './fixtures/mech-crew-save-losses.json';",
    ],
  ]);
  assert.deepEqual(specsForChangedUnits([poseidon], text).specs, [
    'e2e/customizer-mech-crew-roster.spec.ts',
  ]);
});

test('NUL-separated non-ASCII paths survive and a forced count mismatch fails', () => {
  const file = 'public/data/units/Mék 日本.json';
  assert.deepEqual(decodeChangedPaths(file + '\0', '"quoted path"\n'), [file]);
  assert.throws(
    () => decodeChangedPaths(file + '\0', 'one\ntwo\n'),
    /count mismatch/,
  );
});

test('git diff counts an actual non-ASCII changed unit path', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'unit-spec-path-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const file = 'public/data/units/Mék 日本.json';
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), JSON.stringify(unit));
  execFileSync('git', ['-C', repo, 'init', '--quiet']);
  execFileSync('git', ['-C', repo, 'add', '--', file]);
  assert.deepEqual(changedUnitFiles('--cached', { repo }), [file]);
  assert.throws(
    () =>
      changedUnitFiles('base...head', {
        git: (args) => (args.includes('-z') ? file + '\0' : ''),
      }),
    /count mismatch/,
  );
});

const unit = { id: 'x-y', chassis: 'X', model: 'Y', name: 'X Y' };
test('fields-near reaches transitive fixture/helper consumers; bare chassis and distant fields do not', () => {
  const text = new Map([
    ['e2e/fixtures/unit.json', "chassis: 'X',\nmodel: 'Y'"],
    ['e2e/helpers/open.ts', "import unit from '../fixtures/unit.json';"],
    ['e2e/open.spec.ts', "import { open } from './helpers/open';"],
    ['e2e/bare.spec.ts', "chassis: 'X'"],
    ['e2e/far.spec.ts', "chassis: 'X'\n\n\n\n\n\nmodel: 'Y'"],
  ]);
  assert.deepEqual(specsForChangedUnits([unit], text).specs, [
    'e2e/open.spec.ts',
  ]);
});

test('id tokens and full names match, and cyclic helper imports terminate', () => {
  const text = new Map([
    ['e2e/id.spec.ts', "'x-y'"],
    ['e2e/prefix.spec.ts', "'x-y-extra'"],
    ['e2e/name.spec.ts', "'Example Long'"],
    ['e2e/helpers/a.ts', "'x-y'; import './b';"],
    ['e2e/helpers/b.ts', "import './a';"],
    ['e2e/cycle.spec.ts', "import './helpers/b';"],
  ]);
  assert.deepEqual(
    specsForChangedUnits([{ ...unit, name: 'Example Long' }], text).specs,
    ['e2e/cycle.spec.ts', 'e2e/id.spec.ts', 'e2e/name.spec.ts'],
  );
});

test('no unit change returns empty without reading a repository and preserves the exact plan bytes', () => {
  assert.deepEqual(refsForFiles('/nonexistent', ['src/example.ts']).specs, []);
  const tests = CI_SUITES.flatMap(({ files }) =>
    files.map((file) => ({ file, project: 'chromium', key: file })),
  );
  const timing = {
    version: 1,
    milliseconds: Object.fromEntries(tests.map(({ key }) => [key, 100])),
  };
  // Pinned for the worker-adjusted planner (gates 1 worker, library-smoke 4 workers, split=test).
  // Every test is weighed, so unknownKeys is [].
  assert.equal(
    crypto
      .createHash('sha256')
      .update(JSON.stringify(planShards(tests, timing)))
      .digest('hex'),
    'bba12ba6ce195d829142441a48cc532052ee66c85bbc4e2a0128613e6079b50b',
  );
  assert.equal(
    JSON.stringify(planShards(tests, timing, 2, [])),
    JSON.stringify(planShards(tests, timing)),
  );
  assert.deepEqual(suitesForDataSpecs([]), CI_SUITES);
});

test('fixed PR specs are excluded from the generated list and the dynamic suite', () => {
  const fixed = CI_SUITES.flatMap(({ files }) =>
    files.map((file) => `e2e/${file}`),
  );
  const atlas = [
    'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
  ];
  const named = refsForFiles(root, atlas).specs;
  assert.ok(named.includes('e2e/active-session-recovery.spec.ts'));
  assert.ok(named.includes('e2e/battle-view-3d.spec.ts'));
  assert.deepEqual(
    refsForFiles(root, atlas, { exclude: fixed }).specs,
    named.filter((spec) => !fixed.includes(spec)),
  );
  assert.deepEqual(
    suitesForDataSpecs([...fixed, 'e2e/battle-view-3d.spec.ts']).at(-1).files,
    ['battle-view-3d.spec.ts'],
  );
});

test('data invocation pins its shard, workers, output and configured retry policy', () => {
  const data = ['e2e/battle-view-3d.spec.ts'];
  const argv = [
    'test',
    '--data-specs',
    '--project=chromium',
    '--workers=1',
    '--shard=2/2',
    '--output=test-results/data',
  ];
  assert.equal(parseInvocation(argv, data).suite.name, 'data');
  assert.throws(() => parseInvocation(argv, []), /Unknown/);
  assert.throws(
    () => parseInvocation([...argv, '--retries=10'], data),
    /invocation changed/,
  );
  assert.deepEqual(suitesForDataSpecs(data).at(-1).options, []);
  for (const invalid of ['e2e/../outside.spec.ts', 'outside.spec.ts', null])
    assert.throws(() => suitesForDataSpecs([invalid]), /Invalid/);
});

test('the workflow transports the generated JSON to all existing shard invocations and skips empty data', () => {
  const { jobs } = parse(
    fs.readFileSync(path.join(root, '.github/workflows/pr-checks.yml'), 'utf8'),
  );
  // The shard detects the changes itself; the base it compares with is HEAD^1.
  assert.equal(jobs.e2e.steps[0].with['fetch-depth'], 2);
  const at = (name) => jobs.e2e.steps.findIndex((step) => step.name === name);
  const detect = jobs.e2e.steps[at('Detect changes')];
  assert.equal(detect.id, 'changes');
  assert.equal(detect.run, 'node scripts/ci/ci-changes.mjs --no-annotations');
  assert.deepEqual(jobs.e2e.strategy, {
    'fail-fast': false,
    matrix: { shard: [1, 2, 3, 4, 5, 6, 7, 8] },
  });
  assert.equal(jobs.e2e['timeout-minutes'], 15);
  // The data specs run beside the smoke suite, on their own port, and never
  // beside the gates, which have no retry. Both data steps run under the
  // condition that some specs were selected.
  const [gates, start, smoke, report] = [
    'Run seam anchor, customizer and GM ledger regression gates',
    'Start data- and flow-keyed regression specs',
    'Run customizer library and tactical-map visual smoke',
    'Run data- and flow-keyed regression specs',
  ].map(at);
  assert.ok(gates > at('Wait for production build'));
  assert.ok(gates < start && start < smoke && smoke < report);
  for (const index of [start, report]) {
    const step = jobs.e2e.steps[index];
    assert.equal(
      step.if,
      "${{ !cancelled() && steps.changes.outputs.data-specs != '' && steps.changes.outputs.data-specs != '[]' }}",
    );
    assert.equal(step['continue-on-error'], undefined);
  }
  assert.equal(
    jobs.e2e.steps[start].run,
    'node scripts/ci/background-step.mjs start data-specs -- node scripts/playwright/run-ci-e2e.mjs test --data-specs --project=chromium --workers=1 --shard=${{ matrix.shard }}/8 --output=test-results/data',
  );
  assert.equal(
    jobs.e2e.steps[report].run,
    'node scripts/ci/background-step.mjs wait data-specs',
  );
  assert.equal(
    jobs.e2e.steps[start].env.MEKSTATION_E2E_SERVER_COMMAND,
    'node .next/standalone/server.js',
  );
  const ports = [start, smoke].map(
    (index) => jobs.e2e.steps[index].env.MEKSTATION_E2E_PORT,
  );
  assert.notEqual(ports[0], ports[1], 'two servers need two ports');
  assert.ok(jobs['lint-and-test'].needs.includes('e2e'));
  // Every runner step plans the same shard count the matrix runs; a step planning
  // more shards than the matrix has would leave its last shards' tests unrun.
  const shards = jobs.e2e.strategy.matrix.shard;
  const runners = jobs.e2e.steps.filter(({ run }) =>
    run?.includes('scripts/playwright/run-ci-e2e.mjs test'),
  );
  // Every runner plans with the same specs, or the shards would disagree.
  for (const { env } of runners)
    assert.equal(
      env.CI_E2E_DATA_SPECS,
      "${{ steps.changes.outputs.data-specs || '[]' }}",
    );
  const specs = ['e2e/battle-view-3d.spec.ts'];
  const suites = suitesForDataSpecs(specs);
  for (const shard of shards) {
    const names = runners.map(({ run }) => {
      const argv = run
        .replace('${{ matrix.shard }}', String(shard))
        .split('scripts/playwright/run-ci-e2e.mjs ')[1]
        .split(' ');
      const parsed = parseInvocation(argv, specs);
      assert.equal(parsed.shardIndex, shard);
      assert.equal(parsed.shardCount, shards.length);
      return parsed.suite.name;
    });
    assert.deepEqual(names.sort(), suites.map(({ name }) => name).sort());
  }
});

test('each PR shard uploads distinct artifacts and scans every suite for retry-passes', () => {
  const { jobs } = parse(
    fs.readFileSync(path.join(root, '.github/workflows/pr-checks.yml'), 'utf8'),
  );
  const suites = suitesForDataSpecs(['e2e/battle-view-3d.spec.ts']);
  const uploads = jobs.e2e.steps.filter(({ uses }) =>
    uses?.startsWith('actions/upload-artifact@'),
  );
  assert.deepEqual(
    uploads.map((step) => step.with.name),
    [
      'e2e-timings-${{ matrix.shard }}',
      'library-open-screenshots-${{ matrix.shard }}',
      'e2e-report-${{ matrix.shard }}',
    ],
  );
  assert.equal(uploads[0].with['if-no-files-found'], 'error');
  assert.equal(uploads[0].with.path, 'e2e-timings');
  const retry = jobs.e2e.steps.find(
    ({ name }) => name === 'Report E2E retry-passes',
  );
  assert.equal(
    retry.run,
    [
      'node scripts/playwright/report-retry-passes.mjs',
      ...suites.map(({ name }) => `e2e-timings/${name}.json`),
    ].join(' '),
  );
});

test('data files are allocated by measured file weight; unmeasured tests retain the maximum fallback', () => {
  const fixed = CI_SUITES.flatMap(({ files }) =>
    files.map((file) => ({ file, project: 'chromium', key: file })),
  );
  const data = ['e2e/battle-view-3d.spec.ts', 'e2e/unknown.spec.ts'];
  const added = [
    'battle-view-3d.spec.ts',
    'battle-view-3d.spec.ts',
    'unknown.spec.ts',
  ].map((file, i) => ({ file, project: 'chromium', key: `data ${i}` }));
  const timing = {
    version: 1,
    milliseconds: Object.fromEntries(fixed.map(({ key }) => [key, 100])),
    fileMilliseconds: { 'battle-view-3d.spec.ts': 153118 },
  };
  const plan = planShards([...fixed, ...added], timing, 2, data);
  const tasks = plan.shards
    .flatMap(({ tasks }) => tasks)
    .filter(({ suite }) => suite === 'data');
  assert.equal(
    tasks.reduce((sum, t) => sum + t.milliseconds, 0),
    153218,
  );
  assert.equal(plan.unknown, 1);
  assert.equal(tasks.flatMap(({ tests }) => tests).length, 3);
  assert.throws(() => planShards(fixed, timing, 2, data), /Missing PR spec/);
  assert.throws(
    () =>
      planShards(
        [...fixed, ...added],
        { ...timing, fileMilliseconds: { 'battle-view-3d.spec.ts': -1 } },
        2,
        data,
      ),
    /Invalid/,
  );
});
