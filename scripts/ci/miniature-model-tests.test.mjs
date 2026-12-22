// The miniature model tests run once with the pack required, and a run that
// skipped or missed any of them does not count as a pass. PR Checks runs the
// PR part and Nightly Validation runs the gallery part in shards.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import {
  MODEL_FILES_HELPER,
  REQUIRE_MODELS_ENV,
  isGalleryPartFile,
  jestInvocation,
  modelTestFiles,
  reportProblem,
  selectModelFiles,
} from './miniature-model-tests.mjs';

const root = process.cwd();
const runner = fileURLToPath(
  new URL('./miniature-model-tests.mjs', import.meta.url),
);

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

const gallery = (name) => `scripts/miniatures/__tests__/${name}.test.ts`;

test('the gallery part is the gallery and review-stock tests of the miniature builders', () => {
  for (const file of [
    gallery('galleryArmBore'),
    gallery('gallery'),
    gallery('reviewStock'),
  ])
    assert.equal(isGalleryPartFile(file), true, file);
  for (const file of [
    gallery('bodySegmentation'),
    gallery('mountParts'),
    gallery('reviewStockExtra'),
    'scripts/miniatures/__tests__/galleryPrint.test-support.ts',
    'scripts/miniatures/__tests__/deeper/galleryArm.test.ts',
    'src/components/gameplay/miniatureHierarchy/__tests__/galleryClip.test.ts',
    'src/components/gameplay/miniatureAssets/__tests__/stockModel.test.ts',
  ])
    assert.equal(isGalleryPartFile(file), false, file);
});

// Sorted, as modelTestFiles lists them.
const mixed = [
  gallery('galleryA'),
  gallery('galleryB'),
  gallery('galleryC'),
  gallery('mountParts'),
  gallery('reviewStock'),
  'src/a.test.ts',
];

test('neighbouring names go to different shards', () => {
  const pick = (part, shard) => selectModelFiles(mixed, { part, shard });
  assert.deepEqual(pick('pr'), [gallery('mountParts'), 'src/a.test.ts']);
  assert.deepEqual(pick('gallery'), [
    gallery('galleryA'),
    gallery('galleryB'),
    gallery('galleryC'),
    gallery('reviewStock'),
  ]);
  assert.deepEqual(pick('gallery', '1/3'), [
    gallery('galleryA'),
    gallery('reviewStock'),
  ]);
  assert.deepEqual(pick('gallery', '2/3'), [gallery('galleryB')]);
  assert.deepEqual(pick('gallery', '3/3'), [gallery('galleryC')]);
});

test('a selection that could run everything or nothing by mistake is refused', () => {
  const refuses = (options, pattern, files = mixed) =>
    assert.throws(() => selectModelFiles(files, options), pattern);
  refuses({}, /--part must be pr or gallery/);
  refuses({ part: 'all' }, /--part must be pr or gallery/);
  refuses({ part: '' }, /--part must be pr or gallery/);
  for (const shard of ['', '1', '0/3', '4/3', '1/0', 'a/3', '1/3/5', '-1/3'])
    refuses({ part: 'gallery', shard }, /--shard must be k\/n/);
  refuses({ part: 'gallery', shard: '5/5' }, /no model test file/);
  refuses({ part: 'gallery' }, /no model test file/, ['src/a.test.ts']);
  refuses({ part: 'pr' }, /no model test file/, [gallery('galleryA')]);
});

/** Throws unless the groups are non-empty and together hold each file once. */
function assertPartition(files, groups) {
  const owner = new Map();
  for (const [name, members] of Object.entries(groups)) {
    assert.ok(members.length > 0, `${name} is empty`);
    for (const file of members) {
      assert.ok(
        !owner.has(file),
        `${file} is in ${owner.get(file)} and ${name}`,
      );
      owner.set(file, name);
    }
  }
  assert.deepEqual(
    files.filter((file) => !owner.has(file)),
    [],
    'files in no group',
  );
  assert.equal(owner.size, files.length, 'a group holds an unknown file');
}

/** The Nightly job's shard numbers: the one place that sets the shard count. */
function nightlyShards() {
  const workflow = parse(
    fs.readFileSync('.github/workflows/nightly-validation.yml', 'utf8'),
  );
  return workflow.jobs['gallery-model-tests'].strategy.matrix.shard;
}

test("this repository's parts and Nightly shards hold every model test once", () => {
  const all = modelTestFiles(root);
  const pr = selectModelFiles(all, { part: 'pr' });
  const nightly = selectModelFiles(all, { part: 'gallery' });
  assertPartition(all, { pr, gallery: nightly });

  const legs = nightlyShards();
  const shards = Object.fromEntries(
    legs.map((k) => [
      `shard ${k}`,
      selectModelFiles(all, { part: 'gallery', shard: `${k}/${legs.length}` }),
    ]),
  );
  assertPartition(nightly, shards);
  const sizes = Object.values(shards).map((files) => files.length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, String(sizes));

  // Mutants: a file in neither part, an overlap, and an empty shard.
  assert.throws(
    () => assertPartition(all, { pr: pr.slice(1), gallery: nightly }),
    /files in no group/,
  );
  assert.throws(
    () => assertPartition(all, { pr: [...pr, nightly[0]], gallery: nightly }),
    /is in pr and gallery/,
  );
  assert.throws(
    () => assertPartition(nightly, { ...shards, 'shard 1': [] }),
    /shard 1 is empty/,
  );
});

// A stand-in for Jest that reports every file it was given as passed.
const FAKE_JEST = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const files = args.slice(1, args.indexOf('--json'));
const out = args.find((a) => a.startsWith('--outputFile=')).slice(13);
fs.writeFileSync(out, JSON.stringify({
  success: true, numTotalTests: files.length, numPassedTests: files.length,
  numFailedTests: 0, numPendingTests: 0, numTodoTests: 0,
  numFailedTestSuites: 0, numRuntimeErrorTestSuites: 0,
  testResults: files.map((file) => ({ name: path.resolve(file) })),
}));
`;

function runnerRepo() {
  return repo(
    {
      [gallery('galleryA')]: importsHelper,
      [gallery('galleryB')]: importsHelper,
      'src/a.test.ts': importsHelper,
      'node_modules/jest/bin/jest.js': FAKE_JEST,
    },
    ['node_modules/jest/bin/jest.js'],
  );
}

const cli = (dir, ...args) =>
  spawnSync(process.execPath, [runner, ...args], {
    cwd: dir,
    encoding: 'utf8',
  });

test('the command needs a part, and refuses anything it does not understand', () => {
  const dir = runnerRepo();
  try {
    const listed = cli(dir, '--part', 'gallery', '--shard', '2/2', '--list');
    assert.equal(listed.status, 0, listed.stderr);
    assert.equal(listed.stdout.trim(), gallery('galleryB'));
    for (const args of [
      [],
      ['--list'],
      ['--part'],
      ['--part', 'all'],
      ['--part', 'pr', '--shard'],
      ['--part', 'gallery', '--shard', '3/2'],
      ['--part', 'gallery', '--shard', '3/3'],
      ['--part', 'gallery', '--report'],
      ['--part', 'gallery', '--shrad', '1/2'],
      ['--part', 'gallery', '1/2'],
    ]) {
      const run = cli(dir, ...args);
      assert.equal(run.status, 1, `${args.join(' ')}: ${run.stdout}`);
      assert.match(run.stderr, /miniature model tests: FAIL: /, args.join(' '));
      assert.equal(run.stdout, '', `${args.join(' ')} must run nothing`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a run tests its own share and keeps the Jest report when asked', () => {
  const dir = runnerRepo();
  try {
    const report = path.join(dir, 'report.json');
    fs.writeFileSync(report, 'left by an earlier run');
    const args = ['--part', 'gallery', '--shard', '1/2', '--report'];
    const run = cli(dir, ...args, 'report.json');
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /1 file\(s\), 1 passed, 0 failed, 0 skipped/);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(report, 'utf8')).testResults.map(({ name }) =>
        path.basename(name),
      ),
      ['galleryA.test.ts'],
    );
    // A report from an earlier run never stands in for this one.
    fs.writeFileSync(path.join(dir, 'node_modules/jest/bin/jest.js'), '');
    const silent = cli(dir, '--part', 'gallery', '--report', 'report.json');
    assert.equal(silent.status, 1);
    assert.match(silent.stderr, /Jest wrote no report/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
