import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

import cachedTests from '../jest/cached-tests.js';
import { keepPasses } from './keep-jest-results.mjs';

const pass = (letter) => ({
  file: `src/${letter}.test.ts`,
  key: letter.repeat(64),
});
const store = () =>
  cachedTests.createStore(
    fs.mkdtempSync(path.join(os.tmpdir(), 'keep-jest-results-')),
  );

test('the passes of a pull request run join the results main already has', () => {
  const main = store();
  main.put(pass('a').key, { file: pass('a').file });
  const report = { exitCode: 0, passes: [pass('b'), pass('c')] };
  assert.equal(keepPasses(report, main), 2);
  for (const letter of ['a', 'b', 'c'])
    assert.equal(main.get(pass(letter).key)?.file, pass(letter).file);
});

test('a report of a failed run, or without passes, is refused and adds nothing', () => {
  const main = store();
  for (const report of [
    { exitCode: 1, passes: [pass('a')] },
    { passes: [pass('a')] },
    { exitCode: 0 },
    {
      exitCode: 0,
      passes: [pass('a'), { file: 'src/b.test.ts', key: '../b' }],
    },
  ])
    assert.throws(() => keepPasses(report, main));
  assert.equal(main.get(pass('a').key), null);
});

const read = (file) => parse(fs.readFileSync(file, 'utf8'));
const { jobs } = read('.github/workflows/pr-checks.yml');
const steps = jobs['detect-changes'].steps;
const keep = steps.filter(
  (s) => s.uses === './.github/actions/keep-jest-results',
);

test('every result cache a job saves is kept for main when the push repeats a run', () => {
  const saved = [];
  for (const job of Object.values(jobs))
    for (const step of job.steps) {
      if (!/^actions\/cache\/save@/.test(step.uses ?? '')) continue;
      if (!step.with.path.startsWith('.jest-result-cache')) continue;
      for (const shard of job.strategy?.matrix?.shard ?? ['-']) {
        const name = step.with.key
          .replace('${{ env.TEST_PACKAGE }}', job.env?.TEST_PACKAGE)
          .replace('${{ matrix.shard }}', shard)
          .match(/-jest-results-(.+)-\$\{\{ github\.event_name/)[1];
        saved.push(`${name} ${step.with.path}`);
      }
    }
  assert.ok(saved.length >= 6, `found ${saved}`);
  assert.deepEqual(
    keep.map((s) => `${s.with.name} ${s.with.path}`).sort(),
    saved.sort(),
  );
});

test('main takes results only from the run its push repeats', () => {
  const download = steps.find((s) =>
    /^actions\/download-artifact@/.test(s.uses ?? ''),
  );
  assert.equal(download.with['run-id'], '${{ steps.repeat.outputs.run }}');
  assert.equal(download.with.pattern, 'jest-results-*');
  for (const step of [download, ...keep]) {
    assert.equal(step.if, "steps.repeat.outputs.repeat == 'true'", step.name);
    // Losing the saved results costs time, never a check.
    assert.equal(step['continue-on-error'], true, step.name);
  }
  // One folder whatever the number of artifacts: without this a single
  // artifact is unpacked elsewhere than several.
  assert.equal(download.with['merge-multiple'], true);
  assert.equal(download.with.path, 'jest-results');
});

test('each kept package has a report of its own name among the uploaded files', () => {
  const reports = [];
  for (const job of Object.values(jobs)) {
    const written = job.steps.flatMap((s) =>
      [...(s.run ?? '').matchAll(/--report (jest-results-.*?\.json)/g)].map(
        ([, name]) => name,
      ),
    );
    if (written.length === 0) continue;
    assert.ok(
      job.steps.some(
        (s) =>
          /^actions\/upload-artifact@/.test(s.uses ?? '') &&
          s.with.name.startsWith('jest-results-') &&
          s.with.path === 'jest-results-*.json',
      ),
    );
    for (const shard of job.strategy?.matrix?.shard ?? ['-'])
      for (const name of written)
        reports.push(
          name
            .replace('${{ env.TEST_PACKAGE }}', job.env?.TEST_PACKAGE)
            .replace('${{ matrix.shard }}', shard),
        );
  }
  assert.deepEqual(
    reports.sort(),
    keep.map((s) => `jest-results-${s.with.name}.json`).sort(),
  );
});

test('the action adds to the newest results of main and saves them as main does', () => {
  const action = read('.github/actions/keep-jest-results/action.yml');
  const [restore, add, save, clear] = action.runs.steps;
  const key = '${{ runner.os }}-jest-results-${{ inputs.name }}-main-';
  assert.match(restore.uses, /^actions\/cache\/restore@/);
  assert.equal(restore.with['restore-keys'].trim(), key);
  assert.match(add.run, /keep-jest-results\.mjs/);
  assert.match(save.uses, /^actions\/cache\/save@/);
  assert.equal(save.with.key, `${key}\${{ github.run_id }}`);
  assert.match(clear.run, /^rm -rf/);
  for (const step of [restore, add, save, clear]) {
    // A package whose gate was off left no report: main keeps what it has.
    assert.equal(
      step.if,
      "hashFiles(format('jest-results/jest-results-{0}.json', inputs.name)) != ''",
      step.name,
    );
    if (step.with) assert.equal(step.with.path, '${{ inputs.path }}');
  }
});
