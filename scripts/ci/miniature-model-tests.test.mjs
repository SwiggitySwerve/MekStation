// The miniature model tests run once with the pack required, and a run that
// skipped or missed any of them does not count as a pass.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  MODEL_FILES_HELPER,
  REQUIRE_MODELS_ENV,
  jestInvocation,
  modelTestFiles,
  reportProblem,
} from './miniature-model-tests.mjs';

const root = process.cwd();

/** A temp git repository holding `files` ({ path: text }), some left untracked. */
function repo(files, untracked = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-tests-'));
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid', ...args],
      { cwd: dir, encoding: 'utf8' },
    );
  git('init', '-q');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const tracked = Object.keys(files).filter((f) => !untracked.includes(f));
  if (tracked.length > 0) git('add', '--', ...tracked);
  return dir;
}

const importsHelper = `import { itWithModels } from './${MODEL_FILES_HELPER}';\n`;

test('a model test is a test file that imports the model-files helper', () => {
  const dir = repo(
    {
      'src/a/__tests__/reads.test.ts': importsHelper,
      'src/a/__tests__/reads.test.tsx': importsHelper,
      'scripts/b/__tests__/new.test.ts': importsHelper,
      'src/a/__tests__/plain.test.ts': "import { x } from './x';\n",
      // The helper and other non-test files never count.
      [`src/a/__tests__/${MODEL_FILES_HELPER}.ts`]: 'export const x = 1;\n',
      'src/a/uses.ts': importsHelper,
    },
    ['scripts/b/__tests__/new.test.ts'],
  );
  try {
    assert.deepEqual(modelTestFiles(dir), [
      // A file not yet added to git still counts: local runs see it.
      'scripts/b/__tests__/new.test.ts',
      'src/a/__tests__/reads.test.ts',
      'src/a/__tests__/reads.test.tsx',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('no importer gives an empty list, not an error', () => {
  const dir = repo({ 'src/a/__tests__/plain.test.ts': 'export {};\n' });
  try {
    assert.deepEqual(modelTestFiles(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('this repository has model tests, and each one exists', () => {
  const files = modelTestFiles(root);
  assert.ok(files.length > 0, 'at least one model test');
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(root, file)), file);
    assert.match(file, /\.test\.tsx?$/);
  }
});

test('Jest gets exactly the model tests, with the pack required', () => {
  const files = ['src/a.test.ts', 'scripts/b.test.ts'];
  const { args, env } = jestInvocation('/repo', files, '/tmp/r.json', [
    '--ci',
    '--maxWorkers=4',
  ]);
  assert.deepEqual(args.slice(1), [
    '--runTestsByPath',
    ...files,
    '--json',
    '--outputFile=/tmp/r.json',
    '--ci',
    '--maxWorkers=4',
  ]);
  assert.match(args[0], /node_modules[\\/]jest[\\/]bin[\\/]jest\.js$/);
  assert.equal(env[REQUIRE_MODELS_ENV], '1');
});

const files = ['src/a.test.ts', 'scripts/b.test.ts'];

/** A passing Jest JSON report for `files` under `/repo`, with overrides. */
function report(overrides = {}) {
  return {
    success: true,
    numTotalTests: 12,
    numPassedTests: 12,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    numFailedTestSuites: 0,
    numRuntimeErrorTestSuites: 0,
    testResults: files.map((file) => ({
      name: path.join('/repo', file),
      status: 'passed',
    })),
    ...overrides,
  };
}

test('a full pass of every model test file is accepted', () => {
  assert.equal(reportProblem('/repo', report(), files), null);
});

test('a run that proves nothing is refused', () => {
  const refuses = (overrides, pattern, list = files) =>
    assert.match(
      reportProblem('/repo', report(overrides), list) ?? '',
      pattern,
    );
  // No file imports the helper: the list itself is the fault.
  refuses({}, /no test file imports/, []);
  // Zero tests is not a pass.
  refuses({ numTotalTests: 0, numPassedTests: 0 }, /no tests ran/);
  // A skipped test means model files were treated as optional.
  refuses({ numPendingTests: 1, numPassedTests: 11 }, /1 test\(s\) skipped/);
  refuses({ numTodoTests: 2 }, /2 test\(s\) skipped/);
  // A listed file that Jest never ran.
  refuses(
    { testResults: [{ name: path.join('/repo', files[0]), status: 'passed' }] },
    /did not run: scripts\/b\.test\.ts/,
  );
  // Ordinary failures.
  refuses({ success: false, numFailedTests: 1 }, /failed/);
  refuses({ numRuntimeErrorTestSuites: 1 }, /failed/);
  refuses({ numFailedTestSuites: 1 }, /failed/);
});
