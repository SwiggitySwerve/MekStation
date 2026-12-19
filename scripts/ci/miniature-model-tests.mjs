#!/usr/bin/env node
// Runs the Jest files that read miniature model bytes, with the model pack
// required.
//
// Git holds only the two pack manifests; `npm run miniatures:fetch` downloads
// the model files. A test that reads model bytes imports the model-files
// helper and is skipped when the files are absent, so the unit shards pass
// without the pack. This runner is the other half: it runs every such file
// with the pack required (a missing file is then an error) and fails unless
// every file ran, at least one test ran, and none was skipped or failed.
//
// Usage: node scripts/ci/miniature-model-tests.mjs [--list] [-- <jest args>]

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

function main(argv) {
  const root = process.cwd();
  const files = modelTestFiles(root);
  if (argv.includes('--list')) {
    for (const file of files) console.log(file);
    return 0;
  }
  if (files.length === 0) {
    console.error(
      `miniature model tests: FAIL: ${reportProblem(root, {}, [])}`,
    );
    return 1;
  }
  const split = argv.indexOf('--');
  const jestArgs = split === -1 ? [] : argv.slice(split + 1);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'miniature-model-tests-'));
  const reportFile = path.join(dir, 'report.json');
  try {
    const { args, env } = jestInvocation(root, files, reportFile, jestArgs);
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
