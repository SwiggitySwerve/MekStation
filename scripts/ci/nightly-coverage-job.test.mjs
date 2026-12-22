import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

// Nightly "Coverage Thresholds" (row 2.3.76). The job may get faster, but it
// must keep enforcing jest.config.js's thresholds over the same test set.
const workflow = parse(
  fs.readFileSync('.github/workflows/nightly-validation.yml', 'utf8'),
);
const job = workflow.jobs.coverage;
const step = (name) => {
  const found = job.steps.find((s) => s.name === name);
  assert.ok(found, name);
  return found;
};
const run = step('Run unit tests with coverage thresholds');
const NAMESPACE =
  "${{ runner.os }}-jest-coverage-transform-${{ hashFiles('package-lock.json', 'jest.config.js') }}";
const KEY = `${NAMESPACE}-\${{ steps.jest-transform-day.outputs.day }}`;

test('the coverage run keeps the full unit surface and the config thresholds', () => {
  assert.equal(
    run.run,
    'npx jest --selectProjects unit --ci --coverage --cacheDirectory=.jest-cache --maxWorkers=4',
  );
  assert.deepEqual(run.env, { JEST_EXCLUDE_PERF_SENSITIVE: 'true' });
  // One job, no shards: the thresholds are checked on one complete report.
  assert.equal(job.strategy, undefined);
});

// No run has finished yet: six were cancelled at 45 minutes, after 1421 to
// 4089 of 4619 files. Slow files run first, so don't scale those counts. The
// fastest run points to about 53 minutes. The slowest took 1.57 times as long
// to reach the same file count, so about 80.
test('the job has time to finish the whole instrumented run', () => {
  assert.equal(job['timeout-minutes'], 100);
});

test('the transform cache is its own, keyed by transform inputs and a UTC day', () => {
  const day = step('Pick the Jest transform cache day');
  assert.equal(day.id, 'jest-transform-day');
  assert.equal(day.run, 'echo "day=$(date -u +%Y%m%d)" >> "$GITHUB_OUTPUT"');
  const restore = step('Restore coverage Jest transform cache');
  assert.equal(restore.id, 'jest-transform');
  assert.equal(restore.with.path, '.jest-cache');
  assert.equal(restore.with.key, KEY);
  assert.deepEqual(restore.with['restore-keys'].trim().split('\n'), [
    `${NAMESPACE}-`,
  ]);
  const save = step('Save coverage Jest transform cache');
  assert.equal(save.with.path, '.jest-cache');
  assert.equal(save.with.key, KEY);
  assert.equal(
    save.if,
    "${{ !cancelled() && steps.jest-transform.outputs.cache-hit != 'true' }}",
  );
  const order = [day, restore, run, save].map((s) => job.steps.indexOf(s));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  for (const s of [restore, save]) {
    const text = JSON.stringify(s.with);
    assert.doesNotMatch(text, /github\.(sha|run_id|run_number|run_attempt)/);
    // The unit shards restore by the `...-jest-transform-<hash>-unit-` prefix;
    // this namespace must never match it.
    assert.doesNotMatch(text, /-jest-transform-/);
  }
});
