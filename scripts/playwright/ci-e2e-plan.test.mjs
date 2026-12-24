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
  NIGHTLY_DURATIONS,
  NIGHTLY_GREP_INVERT,
  SNAPSHOT_ARGS,
  assertSameTests,
  assertShardNotEmpty,
  assertShardsCoverCensus,
  collectTests,
  laneInvocation,
  nightlyCensusArgs,
  nightlySuites,
  nightlyTaskArgs,
  planLanes,
  planShards,
  planSuiteShards,
  parseInvocation,
  parseNightlyInvocation,
  prCensusArgs,
  prTaskArgs,
  recordDurations,
  retryAccounting,
  shardTestLists,
  suitesForDataSpecs,
  testDescription,
  unknownWeightWarning,
} from './ci-e2e-plan.mjs';
import { checkSharedFlows } from './shared-flows.mjs';

function census() {
  return CI_SUITES.flatMap(({ files }) =>
    files.flatMap((file) =>
      [0, 1].map((i) => {
        const row = {
          file,
          titles: ['group', `case ${i}`],
          project: 'chromium',
        };
        return { ...row, key: testDescription(row) };
      }),
    ),
  );
}
const seed = (tests) => ({
  version: 1,
  milliseconds: Object.fromEntries(
    tests.map(({ key }, i) => [key, (i + 1) * 1000]),
  ),
});
const selected = (plan) =>
  plan.shards.flatMap(({ tasks }) => tasks.flatMap(({ tests }) => tests));

// Keep these guards in the file already executed by PR Checks, without changing
// its browser selection or workflow command.
test('the shared-flow map accounts for every live E2E spec and tracked path', () => {
  checkSharedFlows(fileURLToPath(new URL('../../', import.meta.url)));
});

function sharedFlowFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-shared-flows-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, value = '') => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), value);
  };
  const map = {
    flows: [
      {
        id: 'save',
        owner: 'C3',
        paths: ['src/shared/**'],
        specs: ['e2e/save.spec.ts'],
        tier: 'pr',
        notes: 'Shared save dialog.',
      },
    ],
    'nightly-only-by-design': [
      { spec: 'e2e/layout.spec.ts', reason: 'Layout-only sweep.' },
    ],
  };
  const save = () =>
    write('config/playwright/shared-flows.json', JSON.stringify(map));
  write('src/shared/dialog.ts');
  write('e2e/save.spec.ts');
  write('e2e/layout.spec.ts');
  execFileSync('git', ['-C', root, 'init', '--quiet']);
  execFileSync('git', ['-C', root, 'add', '--all']);
  save();
  return { root, map, save, write };
}

test('shared-flow fixture passes before mutation', (t) => {
  checkSharedFlows(sharedFlowFixture(t).root);
});

for (const [name, mutate, expected] of [
  [
    'unmatched path glob',
    ({ map, write }) => {
      write('src/renamed/untracked.ts');
      map.flows[0].paths.push('src/renamed/**');
    },
    /matches no tracked file/,
  ],
  [
    'new unlisted spec file',
    ({ write }) => write('e2e/nested/new.spec.ts'),
    /Unclassified E2E spec/,
  ],
  [
    'empty by-design reason',
    ({ map }) => {
      map['nightly-only-by-design'][0].reason = ' ';
    },
    /non-empty reason/,
  ],
  [
    'missing spec path',
    ({ map }) => map.flows[0].specs.push('e2e/missing.spec.ts'),
    /Missing spec/,
  ],
  [
    'mapped and by-design overlap',
    ({ map }) => map.flows[0].specs.push('e2e/layout.spec.ts'),
    /both mapped and by-design/,
  ],
  [
    'unknown owner',
    ({ map }) => {
      map.flows[0].owner = 'C5';
    },
    /owner must be C1-C4/,
  ],
  [
    'glob the PR selector reads differently from the guard',
    ({ root, write }) => {
      // picomatch's dot:true matches a dot directory; path.matchesGlob does not.
      write('src/shared/.cache/dialog.ts');
      execFileSync('git', ['-C', root, 'add', '--all']);
    },
    /selection and the guard disagree/,
  ],
]) {
  test(`shared-flow mutant rejected: ${name}`, (t) => {
    const fixture = sharedFlowFixture(t);
    mutate(fixture);
    fixture.save();
    assert.throws(() => checkSharedFlows(fixture.root), expected);
  });
}

test('a pending-only flow passes until its spec lands, then requires promotion', (t) => {
  const { root, map, save, write } = sharedFlowFixture(t);
  const pending = {
    spec: 'e2e/pending.spec.ts',
    owner: 'C4',
    reason: 'C4 campaign save-loss PR 1/2.',
  };
  map.flows.push({
    id: 'persistence',
    owner: 'C4',
    paths: ['src/shared/**'],
    specs: [],
    pendingSpecs: [pending],
    tier: 'pr',
    notes: 'Pending persistence proof.',
  });
  save();
  checkSharedFlows(root);
  write(pending.spec);
  assert.throws(() => checkSharedFlows(root), /Pending spec now exists/);
  map.flows[1].pendingSpecs = [];
  map.flows[1].specs.push(pending.spec);
  save();
  checkSharedFlows(root);
});

for (const field of ['owner', 'reason']) {
  test(`pending spec requires a valid ${field}`, (t) => {
    const { root, map, save } = sharedFlowFixture(t);
    map.flows[0].pendingSpecs = [
      {
        spec: 'e2e/pending.spec.ts',
        owner: 'C4',
        reason: 'Not yet on main.',
        [field]: '',
      },
    ];
    save();
    assert.throws(
      () => checkSharedFlows(root),
      /owner must be C1-C4|non-empty reason/,
    );
  });
}

test('an empty flow requires a pending spec', (t) => {
  const { root, map, save } = sharedFlowFixture(t);
  map.flows[0].specs = [];
  save();
  assert.throws(() => checkSharedFlows(root), /needs specs or pendingSpecs/);
});

test('the GM ledger runs exactly once in the one-worker, zero-retry PR gates', () => {
  const file = 'gm-campaign-ledger-control-plane.spec.ts';
  const gates = CI_SUITES.find(({ name }) => name === 'gates');
  assert.ok(gates.files.includes(file));
  assert.equal(gates.workers, 1);
  assert.ok(gates.options.includes('--retries=0'));
  const tests = census();
  const plan = planShards(tests, seed(tests));
  const ledgerTests = selected(plan).filter((row) => row.file === file);
  assert.equal(ledgerTests.length, 2);
  assertSameTests(
    tests.filter((row) => row.file === file),
    ledgerTests,
  );
  assert.equal(gates.split, 'test');
});

test('every live test appears exactly once, including a test absent from timings', () => {
  const tests = census();
  const timing = seed(tests);
  const added = { ...tests[0], titles: ['new case'] };
  added.key = testDescription(added);
  tests.push(added);
  const plan = planShards(tests, timing);
  assertSameTests(tests, selected(plan));
  assert.equal(plan.unknown, 1);
  assert.equal(plan.count, tests.length);
});

test('duration allocation is deterministic across input order and keeps file-split data specs whole', () => {
  const dataFiles = ['alpha.spec.ts', 'beta.spec.ts'];
  const dataSpecs = dataFiles.map((file) => `e2e/${file}`);
  const tests = [...census(), ...rows(dataFiles, 4)];
  const timing = seed(tests);
  const plan = planShards(tests, timing, 2, dataSpecs);
  assert.deepEqual(
    plan,
    planShards([...tests].reverse(), timing, 2, dataSpecs),
  );
  for (const file of dataFiles) {
    const owners = plan.shards.filter(({ tasks }) =>
      tasks.some(({ tests: taskTests }) =>
        taskTests.some((t) => t.file === file),
      ),
    );
    assert.equal(owners.length, 1, file);
  }
});

test('the slowest test is allocated first across suite boundaries', () => {
  const tests = census();
  const timing = seed(tests);
  const slow = tests.find(
    ({ file }) => file === 'active-session-recovery.spec.ts',
  );
  // Far above the summed seed of every other test, so no other group can
  // spill onto shard 1 however many PR specs the suites list.
  timing.milliseconds[slow.key] = 2_000_000;
  const plan = planShards(tests, timing);
  const gates = CI_SUITES.find(({ name }) => name === 'gates');
  assert.equal(plan.shards[0].milliseconds, 2_000_000 / gates.lanes);
  assert.equal(plan.shards[0].tasks.length, 1);
  assert.equal(plan.shards[0].tasks[0].suite, 'gates');
});

test('missing specs, duplicate tests, foreign projects and corrupt timing fail closed', () => {
  const tests = census();
  for (const bad of [
    [],
    tests.slice(2),
    [...tests, tests[0]],
    [{ ...tests[0], project: 'firefox' }, ...tests.slice(1)],
  ])
    assert.throws(() => planShards(bad, seed(tests)));
  for (const milliseconds of [{}, { bad: -1 }, { bad: NaN }])
    assert.throws(() => planShards(tests, { version: 1, milliseconds }));
});

test('a missing, extra or duplicated selected test cannot pass the census check', () => {
  const tests = census();
  assert.throws(() => assertSameTests(tests, tests.slice(1)));
  assert.throws(() => assertSameTests(tests, [...tests, tests[0]]));
  assertSameTests(tests, [...tests].reverse());
});

function report(duration, retry = 0, status = 'passed') {
  return {
    suites: [
      {
        title: 'active-session-recovery.spec.ts',
        specs: [],
        suites: [
          {
            title: 'group',
            specs: [
              {
                title: 'case',
                file: 'active-session-recovery.spec.ts',
                tests: [
                  {
                    projectName: 'chromium',
                    expectedStatus: 'passed',
                    results: [{ duration, retry, status }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    errors: [],
  };
}

test('recorded durations use first-attempt passes and median observations', () => {
  const timing = recordDurations(
    [report(100), report(300), report(900, 1), report(800, 0, 'failed')],
    ['123'],
  );
  assert.deepEqual(Object.values(timing.milliseconds), [200]);
  assert.deepEqual(timing.sourceRunIds, ['123']);
  assert.equal(
    collectTests(report(1))[0].key,
    '[chromium] › active-session-recovery.spec.ts › group › case',
  );
  assert.throws(() => recordDurations([report(0, 0, 'skipped')], ['123']));
});

test('malformed or ambiguous reporter identities never silently change selection', () => {
  assert.throws(() =>
    collectTests({ errors: [{ message: 'load error' }], suites: [] }),
  );
  const duplicated = report(1);
  duplicated.suites.push(duplicated.suites[0]);
  assert.throws(() => collectTests(duplicated));
  assert.throws(() =>
    testDescription({
      file: 'x.spec.ts',
      project: 'chromium',
      titles: ['bad\ncase'],
    }),
  );
});

test('retry and trace contracts are unchanged', () => {
  assert.deepEqual(CI_SUITES.find(({ name }) => name === 'gates').options, [
    '--retries=0',
    '--trace=retain-on-failure',
  ]);
  assert.deepEqual(
    CI_SUITES.find(({ name }) => name === 'library-smoke').options,
    [],
  );
});

test('the workflow command cannot drop a spec, shard, retry contract or worker limit', () => {
  for (const suite of CI_SUITES) {
    const args = [
      'test',
      ...suite.files.map((f) => `e2e/${f}`),
      '--project=chromium',
      ...suite.options,
      `--workers=${suite.workers}`,
      '--shard=2/2',
      `--output=test-results/${suite.name}`,
    ];
    assert.equal(parseInvocation(args).shardIndex, 2);
    assert.equal(parseInvocation(args).shardCount, 2);
    assert.equal(parseInvocation(args).suite.name, suite.name);
    assert.throws(() =>
      parseInvocation(args.filter((arg) => !arg.startsWith('e2e/'))),
    );
    assert.throws(() =>
      parseInvocation(
        args.map((arg) => (arg === '--shard=2/2' ? '--shard=1/1' : arg)),
      ),
    );
    assert.throws(() => parseInvocation([...args, '--retries=10']));
    assert.throws(() => parseInvocation([...args, '--grep=one-test']));
  }
});

test('PR invocations name their shard count explicitly, from 2 to 8', () => {
  const gates = CI_SUITES.find(({ name }) => name === 'gates');
  const args = (shard) => [
    'test',
    ...gates.files.map((f) => `e2e/${f}`),
    '--project=chromium',
    ...gates.options,
    `--workers=${gates.workers}`,
    shard,
    '--output=test-results/gates',
  ];
  const parsed = parseInvocation(args('--shard=3/4'));
  assert.equal(parsed.suite.name, 'gates');
  assert.equal(parsed.shardIndex, 3);
  assert.equal(parsed.shardCount, 4);
  assert.equal(parseInvocation(args('--shard=8/8')).shardCount, 8);
  for (const bad of [
    '--shard=1',
    '--shard=5/4',
    '--shard=0/4',
    '--shard=1/1',
    '--shard=1/9',
    '--shard=01/4',
    '--shard=1/4x',
  ])
    assert.throws(() => parseInvocation(args(bad)), undefined, bad);
});

// The committed duration seed is the PR census the planner balances; a PR
// suite file the seed has not recorded yet joins at the fallback weight.
function seededPrCensus() {
  const timing = JSON.parse(
    fs.readFileSync(
      new URL('../../config/playwright/ci-durations.json', import.meta.url),
      'utf8',
    ),
  );
  const files = new Set(CI_SUITES.flatMap((suite) => suite.files));
  const tests = Object.keys(timing.milliseconds)
    .map((key) => {
      const [project, file, ...titles] = key.split(' › ');
      const row = { file, titles, project: project.slice(1, -1) };
      return { ...row, key: testDescription(row) };
    })
    .filter(({ file }) => files.has(file));
  for (const file of files)
    if (!tests.some((row) => row.file === file)) tests.push(...rows([file], 1));
  return { tests, timing };
}

test('committed ci-durations.json preserves file-level data weights', () => {
  const { timing } = seededPrCensus();
  assert.ok(
    Array.isArray(timing.fileDurationSourceRunIds) &&
      timing.fileDurationSourceRunIds.length > 0,
    'fileDurationSourceRunIds must be non-empty',
  );
  assert.ok(
    typeof timing.fileMilliseconds?.['battle-view-3d.spec.ts'] === 'number' &&
      timing.fileMilliseconds['battle-view-3d.spec.ts'] > 0,
    'battle-view-3d.spec.ts file weight must be positive',
  );
});

for (const count of [2, 3, 4, 6, 8])
  test(`${count} PR shards partition the census and balance across per-test suites`, () => {
    for (const { tests, timing } of [
      seededPrCensus(),
      { tests: census(), timing: seed(census()) },
    ]) {
      const plan = planShards(tests, timing, count);
      assert.equal(plan.shards.length, count);
      assertShardsCoverCensus(shardTestLists(plan), tests);
      for (const list of shardTestLists(plan)) assertShardNotEmpty(list, 'pr');
      const ms = plan.shards.map(({ milliseconds }) => milliseconds);
      const mean = ms.reduce((a, b) => a + b) / ms.length;
      assert.ok(Math.max(...ms) <= 1.25 * mean, JSON.stringify(ms));
    }
  });

// ---- Suite sets: one planner for the PR suites and the Nightly suite ----

function rows(files, count = 2) {
  return files.flatMap((file) =>
    Array.from({ length: count }, (_, i) => {
      const row = { file, titles: ['group', `case ${i}`], project: 'chromium' };
      return { ...row, key: testDescription(row) };
    }),
  );
}

test('suite fields pin gates and library-smoke per-test splitting, workers, and data per-file weights', () => {
  const gates = CI_SUITES.find(({ name }) => name === 'gates');
  assert.equal(gates.split, 'test');
  assert.equal(gates.workers, 1);
  const librarySmoke = CI_SUITES.find(({ name }) => name === 'library-smoke');
  assert.equal(librarySmoke.split, 'test');
  assert.equal(librarySmoke.workers, 4);
  assert.deepEqual(librarySmoke.files, [
    'customizer-library-open.spec.ts',
    'tactical-map-visual-smoke.spec.ts',
  ]);
  assert.deepEqual(
    CI_SUITES.map(({ name }) => name),
    ['gates', 'library-smoke'],
  );
  const data = suitesForDataSpecs(['e2e/zz-data.spec.ts']).find(
    ({ name }) => name === 'data',
  );
  assert.equal(data.fileWeights, true);
  assert.equal(data.split ?? 'file', 'file');

  // Behaviour, not just the fields: two equally heavy gates, library, or smoke
  // tests land on different shards, and a data file weighs its measured file duration.
  const tests = [...census(), ...rows(['zz-data.spec.ts'])];
  const timing = seed(tests);
  const heavy = [gates.files[0], ...librarySmoke.files];
  for (const row of tests)
    timing.milliseconds[row.key] = heavy.includes(row.file) ? 1_000_000 : 1;
  timing.fileMilliseconds = { 'zz-data.spec.ts': 60_000 };
  const plan = planShards(tests, timing, 2, ['e2e/zz-data.spec.ts']);
  for (const file of heavy) {
    const shards = plan.shards.filter(({ tasks }) =>
      tasks.some(({ tests: list }) => list.some((row) => row.file === file)),
    );
    assert.equal(shards.length, 2, file);
  }
  const dataTask = plan.shards
    .flatMap(({ tasks }) => tasks)
    .find(({ suite }) => suite === 'data');
  assert.equal(data.workers, 1);
  assert.equal(dataTask.milliseconds, 60_000 / data.lanes);
});

test('lanes run every planned test exactly once, keep data files whole and share no port or folder', () => {
  const files = ['alpha', 'beta', 'delta', 'gamma'].map((f) => `${f}.spec.ts`);
  const tests = [...census(), ...rows(files, 4)];
  const timing = seed(tests);
  const suites = suitesForDataSpecs(files.map((file) => `e2e/${file}`));
  const plan = planShards(
    tests,
    timing,
    2,
    files.map((file) => `e2e/${file}`),
  );
  for (const task of plan.shards.flatMap(({ tasks }) => tasks)) {
    const suite = suites.find(({ name }) => name === task.suite);
    const lanes = planLanes(task, suite, timing);
    assertShardsCoverCensus(lanes, task.tests);
    assert.ok(lanes.length <= (suite.lanes ?? 1));
    if (suite.name === 'data')
      for (const file of files)
        assert.ok(
          lanes.filter((lane) => lane.some((row) => row.file === file))
            .length <= 1,
          file,
        );
    // Fewer tests than lanes: no lane may be empty, or it would pass vacuously.
    const one = planLanes({ tests: task.tests.slice(0, 1) }, suite, timing);
    assert.deepEqual(
      one.map((lane) => lane.length),
      [1],
    );
  }
  const gates = CI_SUITES.find(({ name }) => name === 'gates');
  const lanes = [1, 2, 3].map((lane) => laneInvocation(gates, lane, 3, 3600));
  for (const field of ['name', 'output', 'html', 'port'])
    assert.equal(new Set(lanes.map((lane) => lane[field])).size, 3, field);
  assert.ok(lanes.every(({ port }) => port !== 3773));
  // Inside the folders the workflow uploads on a failure.
  assert.equal(lanes[1].output, 'test-results/gates/lane-2');
  assert.equal(lanes[1].html, 'playwright-report-gates/lane-2');
  assert.deepEqual(laneInvocation(gates, 1, 1, 3600), {
    name: 'gates',
    output: 'test-results/gates',
    html: 'playwright-report-gates',
    port: 3600,
  });
});

test('a shard is weighed by all its suites, and only the split data file spreads over shards', () => {
  const files = ['customizer.spec.ts', 'zz-data.spec.ts'];
  const tests = [...census(), ...rows(files, 8)];
  const timing = seed(tests);
  for (const row of tests) timing.milliseconds[row.key] = 1000;
  timing.fileMilliseconds = {
    'customizer.spec.ts': 8000,
    'zz-data.spec.ts': 8000,
  };
  const specs = files.map((file) => `e2e/${file}`);
  const plan = planShards(tests, timing, 4, specs);
  assertShardsCoverCensus(shardTestLists(plan), tests);
  const shardsOf = (file) =>
    shardTestLists(plan).filter((list) => list.some((t) => t.file === file));
  assert.equal(shardsOf('zz-data.spec.ts').length, 1);
  assert.ok(shardsOf('customizer.spec.ts').length > 1);
  for (const { milliseconds, tasks } of plan.shards)
    assert.equal(
      milliseconds,
      tasks.reduce((sum, task) => sum + task.milliseconds, 0),
    );
});

// #3448: unit-spec-refs named a spec of 84 toHaveScreenshot tests for a
// changed unit, and the PR data step ran it against baselines CI does not
// hold (only win32 PNGs are committed). Nightly runs the same tests with
// --ignore-snapshots; every PR suite now takes that rule from the same owner.
test('every PR listing and run ignores snapshot baselines, through the Nightly owner', () => {
  assert.deepEqual(SNAPSHOT_ARGS, ['--ignore-snapshots']);
  // One owner: Nightly's census flags start with the same rule.
  assert.deepEqual(
    nightlyCensusArgs().slice(0, SNAPSHOT_ARGS.length),
    SNAPSHOT_ARGS,
  );
  const dataOnly = suitesForDataSpecs(['e2e/battle-view-3d.spec.ts']);
  const data = dataOnly.find(({ name }) => name === 'data');
  assert.deepEqual(data.files, ['battle-view-3d.spec.ts']);
  for (const suites of [CI_SUITES, dataOnly]) {
    const census = prCensusArgs(suites);
    assert.ok(census.includes('--ignore-snapshots'), 'census');
    for (const suite of suites) {
      const args = prTaskArgs(suite, 'list.txt');
      assert.ok(args.includes('--ignore-snapshots'), suite.name);
      // The flag precedes --output, so no positional file argument follows it.
      assert.ok(
        args.indexOf('--ignore-snapshots') <
          args.indexOf(`--output=test-results/${suite.name}`),
        suite.name,
      );
    }
  }
});

test('PR invocations keep their exact Playwright argv and planner input', () => {
  const suites = suitesForDataSpecs(['e2e/zz-data.spec.ts']);
  // The expressions run-ci-e2e.mjs used inline before the suite-set planner.
  // Since the PR data path ran a screenshot spec against missing baselines (#3448),
  // every PR listing and run also carries the snapshot rule Nightly uses, and
  // leaves out the journal-armed privacy rows a PR shard cannot arm.
  const legacyCensus = [
    ...suites.flatMap(({ files }) => files.map((f) => `e2e/${f}`)),
    '--ignore-snapshots',
    '--grep-invert',
    '@E2E-19|@E2E-25',
  ];
  const legacyTask = (suite, list) => [
    ...suite.files.map((f) => `e2e/${f}`),
    `--test-list=${list}`,
    '--project=chromium',
    `--workers=${suite.workers}`,
    ...suite.options,
    '--ignore-snapshots',
    '--grep-invert',
    '@E2E-19|@E2E-25',
    `--output=test-results/${suite.name}`,
  ];
  assert.deepEqual(prCensusArgs(suites), legacyCensus);
  for (const suite of suites)
    assert.deepEqual(
      prTaskArgs(suite, 'x/y.txt'),
      legacyTask(suite, 'x/y.txt'),
    );
  assert.deepEqual(
    prTaskArgs(
      suites.find(({ name }) => name === 'library-smoke'),
      'l.txt',
    ),
    [
      'e2e/customizer-library-open.spec.ts',
      'e2e/tactical-map-visual-smoke.spec.ts',
      '--test-list=l.txt',
      '--project=chromium',
      '--workers=4',
      '--ignore-snapshots',
      '--grep-invert',
      '@E2E-19|@E2E-25',
      '--output=test-results/library-smoke',
    ],
  );
  assert.deepEqual(
    prTaskArgs(
      suites.find(({ name }) => name === 'data'),
      'd.txt',
    ),
    [
      'e2e/zz-data.spec.ts',
      '--test-list=d.txt',
      '--project=chromium',
      '--workers=1',
      '--ignore-snapshots',
      '--grep-invert',
      '@E2E-19|@E2E-25',
      '--output=test-results/data',
    ],
  );

  // The thin wrapper hands the planner the same suites it always built.
  const tests = [
    ...census(),
    ...rows(['zz-data-a.spec.ts', 'zz-data-b.spec.ts'], 3),
  ];
  const timing = {
    ...seed(tests),
    fileMilliseconds: { 'zz-data-a.spec.ts': 90_000 },
  };
  const data = ['e2e/zz-data-a.spec.ts', 'e2e/zz-data-b.spec.ts'];
  const plans = [];
  for (const count of [2, 3, 4]) {
    for (const specs of [[], data]) {
      const subset = specs.length ? tests : census();
      const wrapped = planShards(subset, timing, count, specs);
      assert.deepEqual(
        wrapped,
        planSuiteShards(subset, timing, count, suitesForDataSpecs(specs)),
      );
      plans.push(wrapped);
    }
  }
  // Pinned from the planner with gates in lanes of 1 worker, library-smoke at 4 workers,
  // per-test split on both, and worker-adjusted effective wall-clock weights.
  // Every test here is weighed, so each plan's unknownKeys is [].
  assert.equal(
    crypto.createHash('sha256').update(JSON.stringify(plans)).digest('hex'),
    'fc74076e9d2676eb260a3e67648e7e388cf391e86407f1339d6aaf7c20e06b81',
  );
});

test('the Nightly suite lists each census file once, sorted, on one worker', () => {
  const tests = rows(['b.spec.ts', 'a.spec.ts', 'nested/c.spec.ts']);
  assert.deepEqual(nightlySuites([...tests, ...tests.slice(0, 1)]), [
    {
      name: 'nightly',
      workers: 1,
      options: [],
      split: 'file',
      files: ['a.spec.ts', 'b.spec.ts', 'nested/c.spec.ts'],
    },
  ]);
  assert.deepEqual(nightlyCensusArgs(), [
    '--ignore-snapshots',
    '--grep-invert',
    '@E2E-19|@E2E-25',
  ]);
  assert.equal(NIGHTLY_GREP_INVERT, '@E2E-19|@E2E-25');
  assert.deepEqual(nightlyTaskArgs(nightlySuites(tests)[0], 'n.txt'), [
    '--test-list=n.txt',
    '--project=chromium',
    '--workers=1',
    '--ignore-snapshots',
    '--grep-invert',
    '@E2E-19|@E2E-25',
    '--output=test-results/nightly',
  ]);
});

test('Nightly invocations are exactly --suite-set nightly --shard=<i>/<n>', () => {
  const parse = (...argv) => parseNightlyInvocation(argv);
  assert.deepEqual(parse('--suite-set', 'nightly', '--shard=2/3'), {
    suite: { name: 'nightly' },
    shardIndex: 2,
    shardCount: 3,
  });
  assert.equal(parse('--suite-set', 'nightly', '--shard=7/9').shardCount, 9);
  for (const bad of [
    ['--suite-set', 'nightly'],
    // The shard count is always explicit, so a workflow typo cannot change it.
    ['--suite-set', 'nightly', '--shard=1'],
    ['--suite-set', 'pr', '--shard=1/3'],
    ['--suite-set', 'nightly', '--shard=0/3'],
    ['--suite-set', 'nightly', '--shard=4/3'],
    ['--suite-set', 'nightly', '--shard=1/0'],
    ['--suite-set', 'nightly', '--shard=1/3', '--retries=3'],
    ['--shard=1/3', '--suite-set', 'nightly'],
  ])
    assert.throws(() => parse(...bad), undefined, bad.join(' '));
  // The PR parser stays PR-only.
  assert.throws(() =>
    parseInvocation(['--suite-set', 'nightly', '--shard=1/2']),
  );
  assert.equal(NIGHTLY_DURATIONS, 'config/playwright/nightly-durations.json');
});

function nightlyFixture(shardCount, files) {
  const tests = rows(files, 3);
  const suites = nightlySuites(tests);
  const timing = seed(tests);
  return {
    tests,
    suites,
    plan: planSuiteShards(tests, timing, shardCount, suites),
  };
}
const nightlyFiles = Array.from({ length: 8 }, (_, i) => `n${i}.spec.ts`);

test('Nightly shards partition the census deterministically and keep files whole', () => {
  const { tests, suites, plan } = nightlyFixture(3, nightlyFiles);
  assert.equal(plan.shards.length, 3);
  assert.deepEqual(
    plan,
    planSuiteShards([...tests].reverse(), seed(tests), 3, suites),
  );
  assertShardsCoverCensus(shardTestLists(plan), tests);
  for (const file of nightlyFiles)
    assert.equal(
      shardTestLists(plan).filter((list) => list.some((t) => t.file === file))
        .length,
      1,
      file,
    );
  for (const list of shardTestLists(plan)) assertShardNotEmpty(list, 'ok');
});

test('a missing or duplicated planned test fails the union check; a zero-test shard fails', () => {
  const { tests, plan } = nightlyFixture(3, nightlyFiles);
  const lists = shardTestLists(plan);
  assert.throws(
    () =>
      assertShardsCoverCensus(
        lists.map((list, i) => (i === 0 ? list.slice(1) : list)),
        tests,
      ),
    /differs/,
  );
  assert.throws(
    () =>
      assertShardsCoverCensus(
        lists.map((list, i) => (i === 2 ? [...list, lists[0][0]] : list)),
        tests,
      ),
    /planned twice/,
  );
  assert.throws(
    () => assertShardsCoverCensus(lists, tests.slice(1)),
    /differs/,
  );
  // More shards than spec files leaves a shard with nothing to run.
  const small = nightlyFixture(3, ['a.spec.ts', 'b.spec.ts']);
  const empty = shardTestLists(small.plan);
  assertShardsCoverCensus(empty, small.tests);
  assert.throws(
    () => empty.forEach((list, i) => assertShardNotEmpty(list, `${i + 1}/3`)),
    /shard 3\/3 has zero tests/,
  );
});

function nightlyReport(file, duration, retry = 0, status = 'passed') {
  return {
    suites: [
      {
        title: file,
        specs: [
          {
            title: 'case',
            file,
            tests: [
              {
                projectName: 'chromium',
                expectedStatus: 'passed',
                results: [{ duration, retry, status }],
              },
            ],
          },
        ],
        suites: [],
      },
    ],
    errors: [],
  };
}

test('Nightly durations come from recordDurations over the Nightly suite set', () => {
  const reports = [
    nightlyReport('a.spec.ts', 100),
    nightlyReport('nested/b.spec.ts', 300),
    nightlyReport('a.spec.ts', 300),
    nightlyReport('a.spec.ts', 900, 1),
  ];
  const timing = recordDurations(
    reports,
    ['7', '8'],
    nightlySuites(reports.flatMap(collectTests)),
  );
  assert.deepEqual(timing, {
    version: 1,
    sourceRunIds: ['7', '8'],
    milliseconds: {
      '[chromium] › a.spec.ts › case': 200,
      '[chromium] › nested/b.spec.ts › case': 300,
    },
  });
  // The PR suite set still rejects a spec outside it.
  assert.throws(() => recordDurations(reports, ['7']), /Unexpected PR test/);
  // A seed recorded this way plans without unknown tests.
  const tests = reports.slice(0, 2).flatMap(collectTests);
  const plan = planSuiteShards(tests, timing, 2, nightlySuites(tests));
  assert.equal(plan.unknown, 0);
});

test('only the recorder writes nightly-durations.json', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-nightly-durations-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'report.json');
  fs.writeFileSync(file, JSON.stringify(nightlyReport('a.spec.ts', 250)));
  const recorder = fileURLToPath(
    new URL('./record-ci-e2e-durations.mjs', import.meta.url),
  );
  const stdout = execFileSync(
    process.execPath,
    [recorder, '--suite-set', 'nightly', '42', file],
    { cwd: dir, encoding: 'utf8' },
  );
  // The recorder prints the seed for the operator to review; it writes nothing.
  assert.deepEqual(JSON.parse(stdout), {
    version: 1,
    sourceRunIds: ['42'],
    milliseconds: { '[chromium] › a.spec.ts › case': 250 },
  });
  assert.deepEqual(fs.readdirSync(dir), ['report.json']);
  // No other planner script writes that path.
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const name of fs.readdirSync(here)) {
    if (!name.endsWith('.mjs') || name.endsWith('.test.mjs')) continue;
    const source = fs.readFileSync(path.join(here, name), 'utf8');
    for (const part of source.split(/write\w*\(/).slice(1))
      assert.doesNotMatch(
        part.slice(0, 160),
        /NIGHTLY_DURATIONS|nightly-durations/,
        name,
      );
  }
});

// ---- Nightly Full E2E shards (E1) ----

test('test.fail() rows record their expected failure; census-skipped rows weigh nothing', () => {
  const report = (expectedStatus, status) => ({
    suites: [
      {
        title: 'r.spec.ts',
        specs: [
          {
            title: 'case',
            file: 'r.spec.ts',
            tests: [
              {
                projectName: 'chromium',
                expectedStatus,
                results: [{ duration: 4000, retry: 0, status }],
              },
            ],
          },
        ],
        suites: [],
      },
    ],
    errors: [],
  });
  const suites = nightlySuites(collectTests(report('failed', 'failed')));
  assert.deepEqual(
    Object.values(
      recordDurations([report('failed', 'failed')], ['1'], suites).milliseconds,
    ),
    [4000],
  );
  // An ordinary test's unexpected failure is still never a weight.
  assert.throws(
    () => recordDurations([report('passed', 'failed')], ['1'], suites),
    /No first-attempt/,
  );
  // A test the census lists as skipped and the seed cannot time weighs 0 and
  // is not unknown; an unweighted runnable test takes the average.
  const tests = [
    ['a.spec.ts', 'passed'],
    ['b.spec.ts', 'skipped'],
    ['c.spec.ts', 'passed'],
  ].map(([file, expectedStatus]) => {
    const row = { file, titles: ['case'], project: 'chromium', expectedStatus };
    return { ...row, key: testDescription(row) };
  });
  const plan = planSuiteShards(
    tests,
    { version: 1, milliseconds: { [tests[0].key]: 5000 } },
    3,
    nightlySuites(tests),
  );
  assert.equal(plan.unknown, 1);
  assert.deepEqual(
    plan.shards.map(({ milliseconds }) => milliseconds),
    [5000, 5000, 0],
  );
});

test('one slow test does not make every new test heavy', () => {
  const tests = ['new-1', 'new-2', 'new-3', 'quick', 'slow'].map((name) => {
    const row = { file: `${name}.spec.ts`, titles: [], project: 'chromium' };
    return { ...row, key: testDescription(row) };
  });
  const plan = planSuiteShards(
    tests,
    {
      version: 1,
      milliseconds: { [tests[3].key]: 2000, [tests[4].key]: 100_000 },
    },
    2,
    nightlySuites(tests),
  );
  assert.equal(plan.unknown, 3);
  assert.equal(
    plan.shards.reduce((sum, { milliseconds }) => sum + milliseconds, 0),
    102_000 + 3 * 51_000,
  );
});

test('the plan names its unweighted tests and warns about them, skipped rows excluded', () => {
  const tests = [
    ['a.spec.ts', 'passed'],
    ['b.spec.ts', 'passed'],
    ['c.spec.ts', 'skipped'],
    ['d.spec.ts', 'passed'],
  ].map(([file, expectedStatus]) => {
    const row = {
      file,
      titles: ['100% case'],
      project: 'chromium',
      expectedStatus,
    };
    return { ...row, key: testDescription(row) };
  });
  const timing = { version: 1, milliseconds: { [tests[0].key]: 5000 } };
  const plan = planSuiteShards(
    [...tests].reverse(),
    timing,
    3,
    nightlySuites(tests),
  );
  // Sorted, so the plan stays independent of census order.
  assert.deepEqual(plan.unknownKeys, [tests[1].key, tests[3].key]);
  assert.equal(plan.unknown, 2);
  assert.equal(
    unknownWeightWarning(plan, 'w.json'),
    '::warning title=Unknown E2E weights::2 tests have no weight in w.json and weigh the average recorded one:' +
      '%0A[chromium] › b.spec.ts › 100%25 case%0A[chromium] › d.spec.ts › 100%25 case',
  );
  // A long list names the first `limit` keys and counts the rest.
  assert.equal(
    unknownWeightWarning(plan, 'w.json', 1).split('%0A').slice(1).join('\n'),
    '[chromium] › b.spec.ts › 100%25 case\n... and 1 more',
  );
  // One unweighted test reads in the singular.
  const one = planSuiteShards(
    tests,
    {
      version: 1,
      milliseconds: Object.fromEntries([0, 3].map((i) => [tests[i].key, 1000])),
    },
    3,
    nightlySuites(tests),
  );
  assert.equal(
    unknownWeightWarning(one, 'w.json'),
    '::warning title=Unknown E2E weights::1 test has no weight in w.json and weighs the average recorded one:' +
      '%0A[chromium] › b.spec.ts › 100%25 case',
  );
  // Fully weighed (the skipped row needs no weight): no warning.
  const weighed = planSuiteShards(
    tests,
    {
      version: 1,
      milliseconds: Object.fromEntries(
        [0, 1, 3].map((i) => [tests[i].key, 1000]),
      ),
    },
    3,
    nightlySuites(tests),
  );
  assert.deepEqual(weighed.unknownKeys, []);
  assert.equal(unknownWeightWarning(weighed, 'w.json'), undefined);
});

test('retry accounting names retry-only passes and keeps expected failures first-attempt', () => {
  const row = (title, expectedStatus, ...statuses) => {
    const test = {
      file: 'a.spec.ts',
      titles: [title],
      project: 'chromium',
      expectedStatus,
      results: statuses.map((status, retry) => ({
        status,
        retry,
        duration: 1,
      })),
    };
    return { ...test, key: testDescription(test) };
  };
  assert.deepEqual(
    retryAccounting([
      row('pass', 'passed', 'passed'),
      row('flaky', 'passed', 'failed', 'passed'),
      row('red', 'passed', 'failed', 'failed', 'timedOut'),
      row('xfail', 'failed', 'failed'),
      row('skip', 'skipped', 'skipped'),
      // Playwright reports the last attempt's expectedStatus; a failure then a
      // runtime skip on the retry is flaky there, so it is retry-only here.
      row('fail-then-skip', 'skipped', 'failed', 'skipped'),
    ]),
    {
      firstAttempt: [
        '[chromium] › a.spec.ts › pass',
        '[chromium] › a.spec.ts › xfail',
      ],
      retryOnly: [
        { key: '[chromium] › a.spec.ts › fail-then-skip', attempts: 2 },
        { key: '[chromium] › a.spec.ts › flaky', attempts: 2 },
      ],
      failed: ['[chromium] › a.spec.ts › red'],
      skipped: ['[chromium] › a.spec.ts › skip'],
    },
  );
});

const nightlyJobs = () =>
  parse(
    fs.readFileSync(
      fileURLToPath(
        new URL(
          '../../.github/workflows/nightly-validation.yml',
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  ).jobs;
const ARMED_STEP = 'Run journal-armed privacy rows (E2E-19, E2E-25)';

test('NIGHTLY_GREP_INVERT is the armed step --grep, and the armed rows run once', () => {
  const jobs = nightlyJobs();
  const armed = jobs['e2e-full-shard'].steps.filter(
    ({ name }) => name === ARMED_STEP,
  );
  assert.equal(armed.length, 1);
  assert.equal(/--grep "([^"]+)"/.exec(armed[0].run)?.[1], NIGHTLY_GREP_INVERT);
  assert.ok(armed[0].run.includes('e2e/gm-two-player-privacy.pack.spec.ts'));
  assert.equal(
    armed[0].env.MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE,
    'enabled',
  );
  // One matrix leg only, and no other step anywhere runs the armed rows.
  assert.equal(armed[0].if, '${{ !cancelled() && matrix.shard == 1 }}');
  const steps = Object.values(jobs).flatMap(({ steps = [] }) => steps);
  assert.equal(
    steps.filter(({ run = '' }) =>
      run.includes(`--grep "${NIGHTLY_GREP_INVERT}"`),
    ).length,
    1,
  );
});

test('the Nightly Full E2E is three run-ci-e2e shards and a summary under the old name', () => {
  const jobs = nightlyJobs();
  const shard = jobs['e2e-full-shard'];
  assert.equal(shard.name, 'Full E2E Shard (chromium, ${{ matrix.shard }}/3)');
  assert.deepEqual(shard.strategy, {
    'fail-fast': false,
    matrix: { shard: [1, 2, 3] },
  });
  assert.equal(shard['timeout-minutes'], 180);
  const run = shard.steps.find(
    ({ name }) => name === 'Run full Playwright e2e suite',
  );
  assert.equal(
    run.run,
    'node scripts/playwright/run-ci-e2e.mjs --suite-set nightly --shard=${{ matrix.shard }}/3',
  );
  assert.deepEqual(run.env, {
    MEKSTATION_E2E_SERVER_COMMAND:
      'cd .next/standalone && node ../../scripts/e2e/relaunching-server.mjs',
    HOSTNAME: '127.0.0.1',
    MEKSTATION_E2E_REPLAY_FIXTURE_ROOT:
      '${{ github.workspace }}/.next/standalone',
  });
  assert.deepEqual(
    shard.steps
      .filter(({ uses = '' }) => uses.startsWith('actions/upload-artifact@'))
      .map((step) => [step.if, step.with.name]),
    [
      ['always()', 'nightly-playwright-report-${{ matrix.shard }}'],
      ['always()', 'nightly-e2e-timings-${{ matrix.shard }}'],
    ],
  );
  const summary = jobs['e2e-full'];
  assert.equal(summary.name, 'Full E2E Suite (chromium)');
  assert.equal(summary.needs, 'e2e-full-shard');
  assert.equal(summary.if, '${{ !cancelled() }}');
  assert.ok(summary['timeout-minutes'] <= 10);
  const check = summary.steps.at(-1);
  assert.equal(
    check.run,
    'node scripts/playwright/summarize-nightly-shards.mjs 3 e2e-shards',
  );
  assert.equal(
    check.env.NIGHTLY_SHARD_RESULT,
    '${{ needs.e2e-full-shard.result }}',
  );
  assert.ok(jobs['notify-on-failure'].needs.includes('e2e-full'));
});
