#!/usr/bin/env node
// Runs the Jest files that read miniature model bytes, with the model pack
// required.
//
// Git holds only the two pack manifests; `npm run miniatures:fetch` downloads
// the model files. A test that reads model bytes imports the model-files
// helper and is skipped when the files are absent, so the package tests pass
// without the pack. This runner is the other half: it runs such files with
// the pack required (a missing file is then an error) and fails unless every
// selected file ran, at least one test ran, and none was skipped or failed.
//
// The files are split in two parts, and this script owns the split. The
// gallery part (isGalleryPartFile) rebuilds model bodies and takes hours, so
// Nightly Validation runs it in shards. The pr part is every other file; PR
// Checks runs it.
//
// Usage: node scripts/ci/miniature-model-tests.mjs --part pr|gallery
//   [--shard k/n] [--only <file>] [--report <file>] [--list] [-- <jest args>]
// --only: run the files that <file> names, one a line (reached-model-tests.mjs
// writes it). Each must be in the part, and an empty list is an error.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** A test file reads model bytes when it imports this helper. */
export const MODEL_FILES_HELPER = 'modelFiles.test-support';

/** Set to '1', the helper treats a missing model file as an error. */
export const REQUIRE_MODELS_ENV = 'MEKSTATION_REQUIRE_MODELS';

/** Repo-relative test files that import the model-files helper, sorted. */
export function modelTestFiles(root) {
  let listed;
  try {
    listed = execFileSync(
      'git',
      [
        'grep',
        '-l',
        '--untracked',
        '-F',
        MODEL_FILES_HELPER,
        '--',
        '*.test.ts',
        '*.test.tsx',
      ],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    // git grep exits 1 when nothing matches.
    if (error.status === 1) return [];
    throw error;
  }
  return listed.split('\n').filter(Boolean).sort();
}

/** True for a model test that runs in Nightly Validation, not in PR Checks. */
export function isGalleryPartFile(file) {
  return /^scripts\/miniatures\/__tests__\/(gallery[^/]*|reviewStock)\.test\.ts$/.test(
    file,
  );
}

/**
 * The files of one part, or of its shard `k/n`. A shard takes every n-th file
 * of the sorted list, so neighbouring names land on different shards. Throws
 * rather than select by a value it does not understand, or select nothing.
 */
export function selectModelFiles(files, { part, shard }) {
  if (part !== 'pr' && part !== 'gallery') {
    throw new Error(`--part must be pr or gallery, not ${part ?? 'absent'}`);
  }
  let selected = files.filter(
    (file) => isGalleryPartFile(file) === (part === 'gallery'),
  );
  if (shard !== undefined) {
    const [, k, n] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(shard) ?? []).map(Number);
    if (!n || k > n) {
      throw new Error(`--shard must be k/n with 1 <= k <= n, not "${shard}"`);
    }
    selected = selected.filter((_, index) => index % n === k - 1);
  }
  if (selected.length === 0) {
    const which = shard === undefined ? '' : ` shard ${shard}`;
    throw new Error(
      `no model test file in part ${part}${which} ` +
        `(of ${files.length} that import ${MODEL_FILES_HELPER})`,
    );
  }
  return selected;
}

/** The files `list` names, one a line. Throws unless each is in `files`. */
export function onlyListed(files, list) {
  const wanted = list.split('\n').filter(Boolean);
  if (wanted.length === 0) throw new Error('--only names no test file');
  const unknown = wanted.filter((file) => !files.includes(file));
  if (unknown.length > 0)
    throw new Error(
      `--only names files not in the part: ${unknown.join(', ')}`,
    );
  return files.filter((file) => wanted.includes(file));
}

/** The Jest command line and environment for `files`. */
export function jestInvocation(root, files, reportFile, jestArgs) {
  return {
    args: [
      path.join(root, 'node_modules/jest/bin/jest.js'),
      '--runTestsByPath',
      ...files,
      '--json',
      `--outputFile=${reportFile}`,
      ...jestArgs,
    ],
    env: { ...process.env, [REQUIRE_MODELS_ENV]: '1' },
  };
}

const toRel = (root, file) =>
  path.relative(root, file).split(path.sep).join('/');

/** Why a Jest JSON report does not prove the model tests passed, or null. */
export function reportProblem(root, report, files) {
  if (files.length === 0) {
    return `no test file imports ${MODEL_FILES_HELPER}`;
  }
  const ran = new Set(report.testResults.map(({ name }) => toRel(root, name)));
  const missing = files.filter((file) => !ran.has(file));
  if (missing.length > 0) return `did not run: ${missing.join(', ')}`;
  if (report.numTotalTests === 0) return 'no tests ran';
  const skipped = report.numPendingTests + report.numTodoTests;
  if (skipped > 0) {
    return `${skipped} test(s) skipped; with the pack required none may be`;
  }
  if (
    !report.success ||
    report.numFailedTests > 0 ||
    report.numFailedTestSuites > 0 ||
    report.numRuntimeErrorTestSuites > 0
  ) {
    return (
      `failed: ${report.numFailedTests} test(s), ` +
      `${report.numFailedTestSuites} file(s), ` +
      `${report.numRuntimeErrorTestSuites} file(s) that did not load`
    );
  }
  return null;
}

/** The runner's options and, after `--`, Jest's. Unknown options throw. */
function parseCommandLine(argv) {
  const split = argv.indexOf('--');
  const { values } = parseArgs({
    args: split === -1 ? argv : argv.slice(0, split),
    options: {
      part: { type: 'string' },
      shard: { type: 'string' },
      only: { type: 'string' },
      report: { type: 'string' },
      list: { type: 'boolean' },
    },
  });
  return { ...values, jestArgs: split === -1 ? [] : argv.slice(split + 1) };
}

function main(argv) {
  const root = process.cwd();
  let options;
  let files;
  try {
    options = parseCommandLine(argv);
    files = selectModelFiles(modelTestFiles(root), options);
    if (options.only !== undefined)
      files = onlyListed(files, fs.readFileSync(options.only, 'utf8'));
  } catch (error) {
    console.error(`miniature model tests: FAIL: ${error.message}`);
    return 1;
  }
  if (options.list) {
    for (const file of files) console.log(file);
    return 0;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'miniature-model-tests-'));
  const reportFile = path.resolve(
    root,
    options.report ?? path.join(dir, 'report.json'),
  );
  try {
    // A kept report from an earlier run must not stand in for this one.
    fs.rmSync(reportFile, { force: true });
    const { args, env } = jestInvocation(
      root,
      files,
      reportFile,
      options.jestArgs,
    );
    const run = spawnSync(process.execPath, args, {
      cwd: root,
      env,
      stdio: 'inherit',
    });
    if (!fs.existsSync(reportFile)) {
      console.error(
        `miniature model tests: FAIL: Jest wrote no report (exit ${run.status})`,
      );
      return 1;
    }
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    console.log(
      `miniature model tests: ${files.length} file(s), ` +
        `${report.numPassedTests} passed, ${report.numFailedTests} failed, ` +
        `${report.numPendingTests + report.numTodoTests} skipped`,
    );
    const problem = reportProblem(root, report, files);
    if (problem) {
      console.error(`miniature model tests: FAIL: ${problem}`);
      return 1;
    }
    return run.status === 0 ? 0 : (run.status ?? 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
