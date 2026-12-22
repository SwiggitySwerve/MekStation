// The gallery part of the miniature model tests is too slow for PR Checks, so
// Nightly Validation runs it in shards (scripts/ci/miniature-model-tests.mjs
// owns the split). This pins the job that keeps those files tested.
// @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const workflow = parse(
  fs.readFileSync('.github/workflows/nightly-validation.yml', 'utf8'),
);
const ID = 'gallery-model-tests';
const SHARDS = [1, 2, 3, 4, 5, 6];
const REPORT = 'gallery-model-tests-${{ matrix.shard }}.json';

/** Throws unless the job runs every shard, proves it and reports a failure. */
function assertGalleryLane(jobs) {
  const job = jobs[ID];
  assert.ok(job, 'the gallery job exists');
  assert.equal(job.needs, 'install-deps');
  assert.equal(job['runs-on'], 'ubuntu-latest');
  assert.equal(job['timeout-minutes'], 60);
  // No condition: a workflow_dispatch on a PR branch runs it too.
  assert.equal(job.if, undefined);
  assert.equal(job['continue-on-error'], undefined);
  assert.deepEqual(job.strategy, {
    'fail-fast': false,
    'max-parallel': SHARDS.length,
    matrix: { shard: SHARDS },
  });

  const at = (match) => job.steps.findIndex(match);
  const fetch = at((s) => s.run === 'npm run miniatures:fetch');
  const run = at((s) => s.name === 'Gallery model tests');
  const upload = at((s) => s.with?.path === REPORT);
  assert.ok(fetch >= 0, 'the shard fetches the pack');
  assert.ok(run > fetch, 'the pack is fetched before the tests');
  assert.ok(upload > run, 'the report is uploaded after the tests');
  for (const step of [job.steps[fetch], job.steps[run]]) {
    assert.equal(step.if, undefined);
    assert.equal(step['continue-on-error'], undefined);
  }
  assert.equal(
    job.steps[run].run,
    `node scripts/ci/miniature-model-tests.mjs --part gallery --shard \${{ matrix.shard }}/${SHARDS.length} --report ${REPORT} -- --ci --maxWorkers=4`,
    'each leg runs its own shard of the gallery part',
  );
  assert.deepEqual(job.steps[run].env, {
    JEST_EXCLUDE_PERF_SENSITIVE: 'true',
    JEST_SPLIT_CORPUS: 'true',
  });
  const { uses, if: when, with: artifact } = job.steps[upload];
  assert.equal(uses, 'actions/upload-artifact@v7');
  assert.equal(when, 'always()');
  assert.equal(
    artifact.name,
    'nightly-gallery-model-tests-${{ matrix.shard }}',
  );
  assert.equal(artifact['retention-days'], 7);

  const notify = jobs['notify-on-failure'];
  assert.ok(notify.needs.includes(ID), 'a failed shard is reported');
  assert.match(notify.steps[0].run, /Lanes:.*gallery miniature model tests/);
}

test('Nightly runs the gallery model tests in six shards and reports failures', () => {
  assertGalleryLane(workflow.jobs);
});

test('a gallery job that loses shards, tests or reports is caught', () => {
  const refuses = (change, pattern) => {
    const jobs = structuredClone(workflow.jobs);
    const job = jobs[ID];
    change(jobs, job, (name) => job.steps.find((s) => s.name === name));
    assert.notDeepEqual(jobs, workflow.jobs, 'the mutant changed nothing');
    assert.throws(() => assertGalleryLane(jobs), pattern);
  };
  refuses((jobs) => {
    jobs['notify-on-failure'].needs = jobs['notify-on-failure'].needs.filter(
      (need) => need !== ID,
    );
  }, /a failed shard is reported/);
  // Five legs of six shards would never run the sixth share.
  refuses((_, job) => job.strategy.matrix.shard.pop());
  refuses((_, job, step) => {
    const tests = step('Gallery model tests');
    tests.run = tests.run.replace(' --shard ${{ matrix.shard }}/6', '');
  }, /its own shard/);
  refuses((_, job, step) => {
    const tests = step('Gallery model tests');
    tests.run = tests.run.replace(' --part gallery', '');
  }, /its own shard/);
  refuses((_, job) => {
    job.steps = job.steps.filter((s) => s.run !== 'npm run miniatures:fetch');
  }, /fetches the pack/);
  refuses((_, job) => {
    job.if = "github.ref == 'refs/heads/main'";
  });
});
