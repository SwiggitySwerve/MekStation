// A pull request runs the model tests its change can reach, and all of them
// when that is in doubt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  modelTestFiles,
  onlyListed,
  selectModelFiles,
} from './miniature-model-tests.mjs';
import { modelTestsForRun, reachedModelTests } from './reached-model-tests.mjs';

const root = process.cwd();
const all = selectModelFiles(modelTestFiles(root), { part: 'pr' });
const reached = (...changed) => reachedModelTests(root, changed).files;

const MODEL_HELPER =
  'src/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support.ts';

test('a changed test runs, and so does every test that imports a changed file', () => {
  for (const file of all) assert.ok(reached(file).includes(file), file);
  assert.deepEqual(reached(MODEL_HELPER), all);
  const some = reached('scripts/miniatures/gallery/stripMesh.ts');
  assert.ok(some.length > 0 && some.length < all.length, some.join(', '));
  // Jest setup is in every closure, whatever the test imports.
  assert.deepEqual(reached('config/jest/jest-dom-skip.js'), all);
});

test('a type-only import and unrelated files reach nothing', () => {
  // The gate's text scan follows `import type` to this file.
  const typeOnly =
    'packages/engine/src/utils/gameplay/gameSessionProtoMechAttackResolution.ts';
  assert.ok(fs.existsSync(typeOnly));
  assert.deepEqual(reached(typeOnly), []);
  assert.deepEqual(reached('README.md'), []);
  assert.deepEqual(reached('config/jest/no-jest-dom-tests.json'), []);
});

test('global inputs, model and unit data, and mocks run every test', () => {
  for (const file of [
    'package-lock.json',
    'scripts/ci/reached-model-tests.mjs',
    'public/miniatures/manifest.json',
    'config/miniature-packs.json',
    'scripts/miniatures/mounts/hardpoints.ts',
    'public/data/units/battlemechs/index.json',
    'src/__mocks__/anything.ts',
  ])
    assert.deepEqual(reached('README.md', file), all, file);
});

test('a deleted file counts when a test still names it or another file took its place', () => {
  assert.deepEqual(reached('src/deleted-by-this-change.ts'), []);
  const file = all.find((name) => name.startsWith('src/'));
  const snapshot = file.replace('__tests__/', '__tests__/__snapshots__/');
  assert.deepEqual(reached(`${snapshot}.snap`), [file]);
  // `./modelFiles.test-support` now resolves to the .ts file beside it.
  const shadowed = MODEL_HELPER.replace(/ts$/, 'js');
  assert.ok(!fs.existsSync(shadowed));
  assert.deepEqual(reached(shadowed), all);
  assert.deepEqual(reached(MODEL_HELPER.replace(/\.ts$/, '/index.ts')), all);
});

test('an import of a deleted file makes its test run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reached-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  try {
    git('init', '-q');
    const helper = "import './modelFiles.test-support';\n";
    write('src/a/modelFiles.test-support.ts', 'export {};\n');
    write('src/a/reads.test.ts', `${helper}import { x } from './gone';\n`);
    write('src/a/other.test.ts', helper);
    git('add', '.');
    assert.deepEqual(reachedModelTests(dir, ['src/a/gone.ts']).files, [
      'src/a/reads.test.ts',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('other events and an unreadable diff run every test', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch'])
    assert.deepEqual(
      modelTestsForRun(root, { GITHUB_EVENT_NAME: event }).files,
      all,
    );
  const pr = { GITHUB_EVENT_NAME: 'pull_request' };
  const broken = modelTestsForRun(root, pr, 'no-such-revision');
  assert.deepEqual(broken.files, all);
  assert.match(broken.reason, /failing open/);
  assert.deepEqual(modelTestsForRun(root, pr, 'HEAD', 'HEAD').files, []);
});

test('the runner takes the chosen files and refuses an empty or foreign list', () => {
  const files = ['a.test.ts', 'b.test.ts', 'c.test.ts'];
  assert.deepEqual(onlyListed(files, 'c.test.ts\na.test.ts\n'), [
    'a.test.ts',
    'c.test.ts',
  ]);
  assert.throws(() => onlyListed(files, '\n'), /names no test file/);
  assert.throws(() => onlyListed(files, 'x.test.ts\n'), /not in the part: x/);
});
