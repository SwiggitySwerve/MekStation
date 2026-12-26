// The test jobs of PR Checks run every Jest file of the unit project once: each
// package's job takes its own files, and its shards split them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

import { readWorkflow } from './workflow-graph.mjs';

const require = createRequire(import.meta.url);
const DurationSequencer = require('../../config/jest/duration-sequencer.js');
const {
  TEST_PACKAGES,
  testPackageOf,
} = require('../../config/jest/test-packages.js');

const root = process.cwd();
const { jobs } = readWorkflow(root);
const SUITES = 'catalog-and-model-tests';

/** The files the package step selects (same project and env). */
function census(testPackage) {
  const stdout = execFileSync(
    process.execPath,
    [
      path.join(root, 'node_modules/jest/bin/jest.js'),
      '--listTests',
      '--json',
      '--selectProjects',
      'unit',
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        TEST_PACKAGE: testPackage,
        JEST_SPLIT_CORPUS: 'true',
        JEST_EXCLUDE_PERF_SENSITIVE: 'true',
      },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  const files = JSON.parse(
    stdout
      .split('\n')
      .reverse()
      .find((line) => line.startsWith('[')),
  );
  assert.ok(Array.isArray(files) && files.length > 100, 'unit census');
  return files;
}

test('the four packages split the unit tests, each file to its own package', () => {
  const all = census('');
  const seen = [];
  for (const name of TEST_PACKAGES) {
    const files = census(name);
    for (const file of files)
      assert.equal(
        testPackageOf(path.relative(root, file).split(path.sep).join('/')),
        name,
        file,
      );
    seen.push(...files);
  }
  assert.deepEqual(seen.sort(), all.sort());
});

// The play tests take under two minutes, so they are a step of the suites job.
const PACKAGE_JOBS = TEST_PACKAGES.filter((name) => name !== 'play');

test('each package but play has a job whose gate, name, matrix and Jest shard agree', () => {
  for (const name of PACKAGE_JOBS) {
    const job = jobs[`${name}-tests`];
    const { TEST_PACKAGE, SHARDS } = job.env;
    assert.equal(TEST_PACKAGE, name);
    assert.deepEqual(
      job.strategy.matrix.shard,
      Array.from({ length: SHARDS }, (_, i) => i + 1),
    );
    assert.equal(
      job.name,
      `${name[0].toUpperCase()}${name.slice(1)} Tests (\${{ matrix.shard }}/${SHARDS})`,
    );
    assert.equal(
      job.if,
      `needs.detect-changes.outputs.${name} == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'`,
    );
    assert.deepEqual(job.steps, jobs['engine-tests'].steps);
  }
  const run = jobs['engine-tests'].steps.find(
    (s) => s.name === 'Run package tests',
  ).run;
  assert.match(
    run,
    /--shard \$\{\{ matrix\.shard \}\}\/\$\{\{ env\.SHARDS \}\} /,
  );
});

test('the shards of a package partition its files', () => {
  const files = census('web').map((file) => ({
    path: file,
    context: { config: { rootDir: root } },
  }));
  const shardCount = jobs['web-tests'].env.SHARDS;
  const seen = jobs['web-tests'].strategy.matrix.shard.flatMap((shardIndex) => {
    const mine = new DurationSequencer().shard(files, {
      shardIndex,
      shardCount,
    });
    assert.ok(mine.length > 0, `shard ${shardIndex}/${shardCount} is empty`);
    return mine.map((t) => t.path);
  });
  assert.deepEqual(seen.sort(), files.map((t) => t.path).sort());
});

// Git holds only the miniature pack manifests. The package jobs run without
// the model files (the tests that read them are skipped there); the suites job
// fetches the pack and runs those tests with the pack required.
test('the suites job runs the play tests and the corpus, combat and model suites, each behind its gate', () => {
  const { steps } = jobs[SUITES];
  const at = (name) => {
    const index = steps.findIndex((s) => s.name === name);
    assert.notEqual(index, -1, name);
    return index;
  };
  for (const [name, gate, run] of [
    [
      'Run play tests',
      'play',
      /^node scripts\/jest\/cached-tests\.js --project unit /,
    ],
    ['Run corpus tests', 'corpus', /cached-tests\.js --project corpus /],
    [
      'Run full-size combat proofs',
      'combat',
      /^node scripts\/ci\/background-step\.mjs start combat-proofs -- npx jest --selectProjects unit --ci .* --runTestsByPath \S+\/simulation-combat-integration\.test\.ts$/,
    ],
    [
      'Finish full-size combat proofs',
      'combat',
      /^node scripts\/ci\/background-step\.mjs wait combat-proofs$/,
    ],
    [
      'Fetch the miniature model pack',
      'miniatures',
      /^npm run miniatures:fetch$/,
    ],
    // The pr part, unsharded: the gallery part runs in Nightly Validation.
    [
      'Miniature model tests',
      'miniatures',
      /^node scripts\/ci\/miniature-model-tests\.mjs --part pr -- --ci /,
    ],
  ]) {
    const step = steps[at(name)];
    assert.match(step.run, run);
    assert.ok(
      step.if.includes(`needs.detect-changes.outputs.${gate} == 'true'`),
      name,
    );
    // Each reports its own failure: none is hidden by `continue-on-error` and
    // an earlier failed step does not stop a later one.
    assert.equal(step['continue-on-error'], undefined, name);
    if (gate !== 'play') assert.match(step.if, /!cancelled\(\)/, name);
  }
  // The play step runs the files the census above counts for the package, with
  // the same command and environment as the other packages' jobs.
  const play = steps[at('Run play tests')];
  const shared = jobs['engine-tests'].steps.find(
    (s) => s.name === 'Run package tests',
  );
  assert.deepEqual(play.env, {
    ...shared.env,
    TEST_PACKAGE: 'play',
  });
  assert.equal(
    play.run,
    shared.run
      .replace('--shard ${{ matrix.shard }}/${{ env.SHARDS }} ', '')
      .replace(
        '${{ env.TEST_PACKAGE }}-${{ matrix.shard }}.json',
        'play-1.json',
      ),
  );
  // Full batch counts: nothing lowers them on this step.
  assert.equal(steps[at('Run full-size combat proofs')].env, undefined);
  // The proofs run beside the corpus tests and the download, and end before the
  // model tests take every core. The step that reports them has their gate.
  assert.ok(at('Run full-size combat proofs') < at('Run corpus tests'));
  assert.ok(
    at('Finish full-size combat proofs') > at('Fetch the miniature model pack'),
  );
  assert.ok(at('Finish full-size combat proofs') < at('Miniature model tests'));
  assert.equal(
    steps[at('Finish full-size combat proofs')].if,
    steps[at('Run full-size combat proofs')].if,
  );
  assert.ok(
    at('Miniature model tests') > at('Fetch the miniature model pack'),
    'the pack is fetched first',
  );
  // Nothing else fetches the pack or runs these tests.
  for (const pattern of [
    /miniature-model-tests\.mjs\b/,
    /\bminiatures:fetch\b/,
  ])
    assert.deepEqual(
      Object.entries(jobs).flatMap(([id, job]) =>
        (job.steps ?? [])
          .filter((s) => pattern.test(s.run ?? ''))
          .map(() => id),
      ),
      [SUITES],
    );
});
