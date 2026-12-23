// Three workflows run on a push to main only when its `paths` say the push can
// change their result. Each list must cover the files its job reads, and each
// workflow must also run daily, because a path list can miss an input.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

import { DESKTOP } from './ci-changes.mjs';
import { importClosure } from './import-closure.cjs';

const root = process.cwd();
const triggers = (file) =>
  parse(fs.readFileSync(`.github/workflows/${file}`, 'utf8')).on;

/** GitHub's filter patterns, as far as these workflows use them. */
function pattern(glob) {
  const source = glob
    .replace(/[.+^${}()|\\]/g, '\\$&')
    .replace(/\*\*\/|\*\*|\*/g, (star) =>
      star === '**/' ? '(?:.*/)?' : star === '**' ? '.*' : '[^/]*',
    );
  return new RegExp(`^${source}$`);
}

/** The last matching pattern decides; `!` excludes. */
function matches(paths, file) {
  let included = false;
  for (const path of paths) {
    const excluded = path.startsWith('!');
    if (pattern(excluded ? path.slice(1) : path).test(file))
      included = !excluded;
  }
  return included;
}

function assertCovers(paths, files) {
  assert.ok(files.length > 0);
  const missed = files.filter((file) => !matches(paths, file));
  assert.deepEqual(missed.slice(0, 10), [], `${missed.length} files missed`);
}

const tracked = execFileSync('git', ['ls-files'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\n')
  .filter(Boolean);

test('every workflow with push paths also runs daily and by hand', () => {
  const filtered = fs
    .readdirSync('.github/workflows')
    .filter((file) => triggers(file)?.push?.paths);
  assert.deepEqual(filtered.sort(), [
    'camp01-live-adversarial.yml',
    'desktop-packs.yml',
    'parity-scoreboard.yml',
  ]);
  for (const file of filtered) {
    const on = triggers(file);
    assert.match(on.schedule?.[0]?.cron ?? '', /^\d+ \d+ \* \* \*$/, file);
    assert.ok('workflow_dispatch' in on, file);
    assert.ok(on.push.paths.includes(`.github/workflows/${file}`), file);
  }
});

// Jest runs the files of --runTestsByPath that exist and says nothing of the
// rest, so a renamed test would leave its step unnoticed.
test('every test file a workflow names exists', () => {
  const missing = fs.readdirSync('.github/workflows').flatMap((workflow) => {
    const text = fs.readFileSync(`.github/workflows/${workflow}`, 'utf8');
    const named = text.match(
      /\b(?:src|packages|scripts|desktop)\/[\w./[\]-]+\.test\.\w+/g,
    );
    return (named ?? [])
      .filter((file) => !fs.existsSync(file))
      .map((file) => `${workflow}: ${file}`);
  });
  assert.deepEqual(missing, []);
});

test('Desktop Packs runs for every packaging input a pull request packs win/mac for', () => {
  const { paths } = triggers('desktop-packs.yml').push;
  const inputs = tracked.filter(
    (file) =>
      // PR Checks' own legs, not this workflow's.
      file !== '.github/workflows/pr-checks.yml' &&
      DESKTOP.some((rule) => rule.test(file)),
  );
  assertCovers(paths, inputs);
  assert.throws(
    () =>
      assertCovers(
        paths.filter((path) => path !== 'desktop/**'),
        inputs,
      ),
    /files missed/,
  );
});

test('the parity scoreboard runs for every file its census imports', () => {
  const { paths } = triggers('parity-scoreboard.yml').push;
  // parity-scoreboard-github.mjs only compares and publishes, so its own
  // imports count and what the shared report transport imports does not.
  const files = [
    ...importClosure(root, [
      'scripts/ci/parity-scoreboard.mjs',
      'scripts/unit-bv-pipeline.ts',
      'scripts/vehicle-aero-bv-delta-cli.ts',
    ]),
    'scripts/ci/parity-scoreboard-github.mjs',
    'scripts/ci/ci-report-github.mjs',
    'scripts/ci/markdown.mjs',
    'config/reference/parity-scoreboard.json',
    'config/reference-policy/expected-reference-policy.json',
    'scripts/unit-conversion/strict-families.json',
  ];
  assertCovers(paths, files);
  assert.throws(
    () =>
      assertCovers(
        paths.filter((path) => path !== 'packages/*/src/services/**'),
        files,
      ),
    /files missed/,
  );
});

test('the CAMP-01 probes run for every file they import', () => {
  const { paths } = triggers('camp01-live-adversarial.yml').push;
  assertCovers(paths, [
    ...importClosure(root, [
      'scripts/qc/run-camp01-live-adversarial.mjs',
      'scripts/qc/camp01-live-signal.mjs',
    ]),
    'playwright.config.ts',
  ]);
});
