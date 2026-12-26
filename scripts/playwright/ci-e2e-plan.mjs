// Owns the PR and Nightly browser-test inventories, retry policies and duration
// allocation. A timing miss changes a weight only: selection always comes from
// live tests. A suite may set `split: 'test'` (allocate per test instead of per
// file) and `fileWeights: true` (weigh by timing.fileMilliseconds). `lanes: n`
// runs a shard's part of the suite as n Playwright runs side by side, each with
// its own server, port and database; `workers` counts the workers of one lane.
import crypto from 'node:crypto';

import { median } from '../lib/statistics.mjs';

export const CI_SUITES = [
  {
    name: 'gates',
    // A third lane was no faster on the hosted 4-CPU runner (run 51679455621).
    workers: 1,
    lanes: 2,
    options: ['--retries=0', '--trace=retain-on-failure'],
    split: 'test',
    files: [
      'active-session-recovery.spec.ts',
      'seam-roster-materialization-handoff.spec.ts',
      'seam-fresh-construction-no-instant-defeat.spec.ts',
      'customizer-equipment-catalog.spec.ts',
      'customizer-record-sheet-rendering.spec.ts',
      'customizer-edit-recovery.spec.ts',
      // Saves canonical tripod/QuadVee units through the customizer; it ran
      // only in the nightly and missed #3338's save confirmation (42795664179).
      'customizer-mech-crew-roster.spec.ts',
      'gm-campaign-ledger-control-plane.spec.ts',
    ],
  },
  {
    // One 4-worker run for both suites: one server boot and census instead of
    // two, and the short smoke tests fill workers the long library flows idle.
    name: 'library-smoke',
    workers: 4,
    options: [],
    split: 'test',
    files: [
      'customizer-library-open.spec.ts',
      'tactical-map-visual-smoke.spec.ts',
    ],
  },
];

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function suitesForDataSpecs(dataSpecs = []) {
  if (
    !Array.isArray(dataSpecs) ||
    dataSpecs.some(
      (file) =>
        typeof file !== 'string' ||
        !/^e2e\/[\w./-]+\.spec\.ts$/.test(file) ||
        file.includes('..'),
    )
  )
    throw new Error('Invalid data-keyed E2E spec list');
  const fixed = new Set(CI_SUITES.flatMap(({ files }) => files));
  const files = [...new Set(dataSpecs.map((file) => file.slice(4)))]
    .filter((file) => !fixed.has(file))
    .sort(compare);
  return files.length
    ? [
        ...CI_SUITES,
        {
          name: 'data',
          // Never more workers instead of lanes: the multiplayer and solo
          // campaign specs fail when they share one server.
          workers: 1,
          lanes: 2,
          options: [],
          fileWeights: true,
          // Whole files, except one whose independent tests take longer than
          // everything else a shard runs.
          splitFiles: ['customizer.spec.ts'],
          // Whatever port the app has, its home network door opens on 3816.
          oneLane: 'home-door',
          files,
        },
      ]
    : CI_SUITES;
}

// The Nightly suite set: one single-worker suite over every spec file the live
// census contains. The census is the whole Chromium listing; the runner passes
// the suite set and durations file below to the planner.
export const NIGHTLY_SUITE_NAME = 'nightly';
export const NIGHTLY_DURATIONS = 'config/playwright/nightly-durations.json';

export function nightlySuites(tests) {
  return [
    {
      name: NIGHTLY_SUITE_NAME,
      workers: 1,
      options: [],
      split: 'file',
      files: [...new Set(tests.map(({ file }) => file))].sort(compare),
    },
  ];
}

// Playwright arguments, owned here so a runner change cannot drift from the
// invocation the contract tests pin. PR selection names its spec files; Nightly
// selects by the generated --test-list inside the census.

// No screenshot baselines are committed, so CI compares none: a
// toHaveScreenshot assertion runs as a page check.
// Nightly and every PR suite, the data-keyed one included (#3448), use this.
export const SNAPSHOT_ARGS = ['--ignore-snapshots'];

// A PR suite task that runs longer is killed and fails its shard.
export const PR_TASK_TIMEOUT_MS = 600_000;

export const prCensusArgs = (suites) => [
  ...suites.flatMap(({ files }) => files.map((f) => `e2e/${f}`)),
  ...SNAPSHOT_ARGS,
];

export const prTaskArgs = (
  suite,
  list,
  output = `test-results/${suite.name}`,
) => [
  ...suite.files.map((f) => `e2e/${f}`),
  `--test-list=${list}`,
  '--project=chromium',
  `--workers=${suite.workers}`,
  ...suite.options,
  ...SNAPSHOT_ARGS,
  `--output=${output}`,
];

export const nightlyCensusArgs = () => [...SNAPSHOT_ARGS];

export const nightlyTaskArgs = (suite, list) => [
  `--test-list=${list}`,
  '--project=chromium',
  `--workers=${suite.workers}`,
  ...suite.options,
  ...nightlyCensusArgs(),
  `--output=test-results/${suite.name}`,
];

/**
 * Nightly mode: `--suite-set nightly --shard=<i>/<n>` and nothing else. The
 * shard count is always explicit, so a workflow typo cannot change it.
 */
export function parseNightlyInvocation(argv) {
  const [flag, name, shard, ...rest] = argv;
  const match = /^--shard=(\d+)\/(\d+)$/.exec(shard ?? '');
  if (flag !== '--suite-set' || name !== 'nightly' || !match || rest.length)
    throw new Error('Expected --suite-set nightly --shard=<i>/<n>');
  const shardIndex = Number(match[1]);
  const shardCount = Number(match[2]);
  if (!(shardCount >= 1 && shardIndex >= 1 && shardIndex <= shardCount))
    throw new Error(`Invalid Nightly shard ${shardIndex}/${shardCount}`);
  // The full suite needs the census, so the runner builds it after listing.
  return { suite: { name: NIGHTLY_SUITE_NAME }, shardIndex, shardCount };
}

/**
 * PR mode: one suite's exact argv with `--shard=<i>/<n>`, n from 2 to 8. The
 * shard count is always explicit, so a workflow typo cannot change it.
 */
export function parseInvocation(argv, dataSpecs = []) {
  const shard = argv.find((arg) => arg.startsWith('--shard='));
  const match = /^--shard=([1-8])\/([2-8])$/.exec(shard ?? '');
  if (!match || Number(match[1]) > Number(match[2]))
    throw new Error(
      'Expected --shard=<i>/<n> with 1 <= i <= n and 2 <= n <= 8',
    );
  const suite = argv.includes('--data-specs')
    ? suitesForDataSpecs(dataSpecs).find(({ name }) => name === 'data')
    : CI_SUITES.find(({ files }) =>
        files.every((file) => argv.includes(`e2e/${file}`)),
      );
  if (!suite) throw new Error('Unknown PR E2E suite');
  const expected = [
    'test',
    ...(suite.name === 'data'
      ? ['--data-specs']
      : suite.files.map((file) => `e2e/${file}`)),
    '--project=chromium',
    ...suite.options,
    `--workers=${suite.workers}`,
    shard,
    `--output=test-results/${suite.name}`,
  ];
  if (JSON.stringify(argv) !== JSON.stringify(expected))
    throw new Error(
      'PR E2E invocation changed its files, workers or retry policy',
    );
  return {
    suite,
    shardIndex: Number(match[1]),
    shardCount: Number(match[2]),
  };
}
export function testDescription({ file, titles, project }) {
  // Playwright's native --test-list format uses this separator. Refuse an
  // ambiguous identity rather than silently selecting a different test.
  for (const part of [file, project, ...titles]) {
    if (!part || /[\r\n›]/u.test(part))
      throw new Error(`Unrepresentable test identity: ${JSON.stringify(part)}`);
  }
  return [`[${project}]`, file, ...titles].join(' › ');
}

/** Read the public JSON reporter format, from either --list or a real run. */
export function collectTests(report) {
  if (!Array.isArray(report.suites) || report.errors?.length)
    throw new Error('Playwright collection failed or its census is missing');
  const tests = [];
  function visit(suite, titles, isFile) {
    const parents = isFile ? [] : [...titles, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const result of spec.tests ?? []) {
        const row = {
          file: spec.file.replaceAll('\\', '/'),
          titles: [...parents, spec.title],
          project: result.projectName,
          results: result.results ?? [],
          expectedStatus: result.expectedStatus,
        };
        row.key = testDescription(row);
        tests.push(row);
      }
    }
    for (const child of suite.suites ?? []) visit(child, parents, false);
  }
  for (const suite of report.suites) visit(suite, [], true);
  const keys = new Set(tests.map(({ key }) => key));
  if (keys.size !== tests.length) throw new Error('Duplicate test identities');
  return tests;
}

export function censusHash(tests) {
  return crypto
    .createHash('sha256')
    .update(
      tests
        .map(({ key }) => key)
        .sort(compare)
        .join('\n'),
    )
    .digest('hex');
}

function suiteFor(test, suites = CI_SUITES) {
  const suite = suites.find(({ files }) => files.includes(test.file));
  if (!suite || test.project !== 'chromium')
    throw new Error(`Unexpected PR test: ${test.key}`);
  return suite;
}

export function recordDurations(reports, sourceRunIds, suites = CI_SUITES) {
  const observations = new Map();
  for (const report of reports) {
    for (const test of collectTests(report)) {
      suiteFor(test, suites);
      // A test.fail() row that fails as expected ran in full: its time is a
      // real weight, or the planner would only guess it.
      const passed = test.results.filter(
        ({ status, retry, duration }) =>
          (status === 'passed' ||
            (status === 'failed' && test.expectedStatus === 'failed')) &&
          retry === 0 &&
          duration > 0,
      );
      if (!passed.length) continue;
      const values = observations.get(test.key) ?? [];
      values.push(...passed.map(({ duration }) => duration));
      observations.set(test.key, values);
    }
  }
  if (!observations.size) throw new Error('No first-attempt passing durations');
  return {
    version: 1,
    sourceRunIds,
    // A seed schedules work, never caches results or decides which tests run.
    milliseconds: Object.fromEntries(
      [...observations]
        .sort(([a], [b]) => compare(a, b))
        .map(([key, values]) => [key, Math.round(median(values))]),
    ),
  };
}

export function planShards(tests, timing, shardCount = 2, dataSpecs = []) {
  return planSuiteShards(
    tests,
    timing,
    shardCount,
    suitesForDataSpecs(dataSpecs),
  );
}

export function planSuiteShards(tests, timing, shardCount, suites) {
  if (!Number.isInteger(shardCount) || shardCount < 1)
    throw new Error('Invalid E2E shard count');
  if (timing.version !== 1 || !timing.milliseconds)
    throw new Error('Unsupported E2E duration seed');
  if (
    !tests.length ||
    new Set(tests.map(({ key }) => key)).size !== tests.length
  )
    throw new Error('Empty or duplicated E2E census');
  for (const suite of suites) {
    for (const file of suite.files) {
      if (!tests.some((test) => test.file === file))
        throw new Error(`Missing PR spec: ${file}`);
    }
  }
  const observed = Object.values(timing.milliseconds);
  if (!observed.length || observed.some((n) => !Number.isFinite(n) || n <= 0))
    throw new Error('Invalid E2E durations');
  // A new test most likely takes about as long as the others. The longest
  // time would let a few new tests decide the whole split.
  const fallback = observed.reduce((sum, n) => sum + n, 0) / observed.length;
  const fileCounts = new Map();
  for (const test of tests)
    fileCounts.set(test.file, (fileCounts.get(test.file) ?? 0) + 1);
  const groups = new Map();
  const unknownKeys = [];
  for (const test of tests) {
    const suite = suiteFor(test, suites);
    // Keep file-level suites (data, nightly) intact; gates and library-smoke
    // split at test boundaries so their independent cases balance evenly across
    // all shards.
    const splitsTests =
      suite.split === 'test' || suite.splitFiles?.includes(test.file);
    const together = suite.together && test.file.startsWith(suite.together);
    const groupKey = splitsTests
      ? test.key
      : together
        ? suite.together
        : test.file;
    const group = groups.get(groupKey) ?? {
      key: groupKey,
      suite: suite.name,
      tests: [],
      milliseconds: 0,
    };
    const fileWeight = suite.fileWeights
      ? timing.fileMilliseconds?.[test.file]
      : undefined;
    if (
      fileWeight !== undefined &&
      (!Number.isFinite(fileWeight) || fileWeight <= 0)
    )
      throw new Error('Invalid E2E file duration');
    let rawDuration =
      fileWeight === undefined
        ? timing.milliseconds[test.key]
        : fileWeight / fileCounts.get(test.file);
    // The census lists test.skip/test.fixme rows as skipped. They never run,
    // so they weigh nothing instead of the average recorded weight.
    if (rawDuration === undefined && test.expectedStatus === 'skipped')
      rawDuration = 0;
    if (rawDuration === undefined) unknownKeys.push(test.key);
    group.tests.push(test);
    // Weigh by effective wall-clock duration (raw test time divided by the
    // tests the suite runs at once) so suites with different lane and worker
    // counts balance evenly across shards.
    group.milliseconds +=
      (rawDuration ?? fallback) / (suite.workers * (suite.lanes ?? 1));
    groups.set(groupKey, group);
  }
  const shards = Array.from({ length: shardCount }, (_, index) => ({
    shard: index + 1,
    milliseconds: 0,
    tasks: [],
  }));
  for (const group of [...groups.values()].sort(
    (a, b) => b.milliseconds - a.milliseconds || compare(a.key, b.key),
  )) {
    const shard = [...shards].sort(
      (a, b) => a.milliseconds - b.milliseconds || a.shard - b.shard,
    )[0];
    let task = shard.tasks.find(({ suite }) => suite === group.suite);
    if (!task) {
      task = { suite: group.suite, milliseconds: 0, tests: [] };
      shard.tasks.push(task);
    }
    task.tests.push(...group.tests);
    task.milliseconds += group.milliseconds;
    shard.milliseconds += group.milliseconds;
  }
  for (const shard of shards) {
    shard.tasks.sort((a, b) => compare(a.suite, b.suite));
    for (const task of shard.tasks)
      task.tests.sort((a, b) => compare(a.key, b.key));
  }
  return {
    version: 1,
    censusHash: censusHash(tests),
    count: tests.length,
    unknown: unknownKeys.length,
    unknownKeys: unknownKeys.sort(compare),
    shards,
  };
}

/**
 * Split one shard's part of a suite over its lanes with the same planner, so
 * files that stay whole across shards stay whole here too, and files named
 * `oneLane…` never run side by side. Returns one test list per lane; a lane that
 * would get no test is left out.
 */
export function planLanes(task, suite, timing) {
  const files = new Set(task.tests.map(({ file }) => file));
  const plan = planSuiteShards(task.tests, timing, suite.lanes ?? 1, [
    {
      ...suite,
      files: suite.files.filter((file) => files.has(file)),
      together: suite.oneLane,
    },
  ]);
  const lanes = shardTestLists(plan).filter((tests) => tests.length);
  assertShardsCoverCensus(lanes, task.tests);
  return lanes;
}

/** Playwright arguments and environment of one lane; a lone lane adds nothing. */
export function laneInvocation(suite, lane, laneCount, basePort) {
  const folder = laneCount > 1 ? `/lane-${lane}` : '';
  return {
    name: laneCount > 1 ? `${suite.name}-lane-${lane}` : suite.name,
    output: `test-results/${suite.name}${folder}`,
    html: `playwright-report-${suite.name}${folder}`,
    // Steps of 100 from 3600 pass by the reserved port 3773.
    port: basePort + (lane - 1) * 100,
  };
}

/**
 * One GitHub warning naming the tests that took the fallback weight, or
 * undefined when none did. With files kept whole (Nightly), a few of them can
 * unbalance every shard. A warning only: the plan and the run are unchanged.
 */
export function unknownWeightWarning(plan, source, limit = 20) {
  const keys = plan.unknownKeys;
  if (!keys.length) return undefined;
  const shown = keys.slice(0, limit);
  if (keys.length > limit) shown.push(`... and ${keys.length - limit} more`);
  // Workflow-command data escaping; a test key cannot hold CR or LF.
  const lines = shown.map((line) => line.replaceAll('%', '%25'));
  const count = keys.length === 1 ? '1 test has' : `${keys.length} tests have`;
  const weigh = keys.length === 1 ? 'weighs' : 'weigh';
  return `::warning title=Unknown E2E weights::${count} no weight in ${source} and ${weigh} the average recorded one:%0A${lines.join('%0A')}`;
}

export function assertSameTests(expected, observed) {
  const wanted = expected.map(({ key }) => key).sort(compare);
  const actual = observed.map(({ key }) => key).sort(compare);
  if (JSON.stringify(wanted) !== JSON.stringify(actual))
    throw new Error('Executed E2E census differs from the planned test set');
}

/** One test list per shard, from a full plan. */
export const shardTestLists = (plan) =>
  plan.shards.map(({ tasks }) => tasks.flatMap(({ tests }) => tests));

/** A shard that runs nothing would pass vacuously: fail it instead. */
export function assertShardNotEmpty(tests, label) {
  if (!tests.length) throw new Error(`E2E shard ${label} has zero tests`);
}

/** The N shard test lists partition the census: none missing, none duplicated. */
export function assertShardsCoverCensus(shardLists, census) {
  const all = shardLists.flat();
  const seen = new Set();
  for (const { key } of all) {
    if (seen.has(key)) throw new Error(`E2E test planned twice: ${key}`);
    seen.add(key);
  }
  assertSameTests(census, all);
}

/**
 * Retry accounting over executed tests (merged across shards). A test is a
 * first-attempt result when its first attempt had the expected status
 * (test.fail() rows expect 'failed'), retry-only when only a retry did, and
 * failed when no attempt did. Retry-only passes are named, never folded in.
 * A test is skipped only when every attempt skipped: like Playwright, a failure
 * followed by a runtime skip on the retry (reported with expectedStatus
 * 'skipped') is flaky, so it lands in retry-only.
 */
export function retryAccounting(tests) {
  const firstAttempt = [];
  const retryOnly = [];
  const failed = [];
  const skipped = [];
  for (const test of [...tests].sort((a, b) => compare(a.key, b.key))) {
    const attempts = [...test.results].sort((a, b) => a.retry - b.retry);
    const expected = test.expectedStatus ?? 'passed';
    if (
      attempts.length > 0 &&
      attempts.every(({ status }) => status === 'skipped')
    )
      skipped.push(test.key);
    else if (attempts[0]?.status === expected) firstAttempt.push(test.key);
    else if (attempts.at(-1)?.status === expected)
      retryOnly.push({ key: test.key, attempts: attempts.length });
    else failed.push(test.key);
  }
  return { firstAttempt, retryOnly, failed, skipped };
}
