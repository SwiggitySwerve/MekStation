#!/usr/bin/env node
// Chooses which miniature model tests a pull request runs: those of the pr part
// (miniature-model-tests.mjs) that its changes can reach. With none, the job
// does not download the model pack either.
//
// The `miniatures` gate (ci-changes.mjs) asks whether a change reaches any of
// these tests by a text scan that also follows type-only imports. This asks it
// of each file, by the closure the Jest result cache keys on
// (scripts/jest/cached-tests.js): @swc/jest erases type-only imports, so they
// cannot change a result. It needs @swc/core, so it runs after the install.
//
// Every test runs when there is any doubt: outside pull requests, for a global
// input, for the gate's data files (manifests, builders, unit data), for a
// Jest mock, and when anything here throws. A test whose imports the scan
// cannot follow always runs.
//
// Usage: node scripts/ci/reached-model-tests.mjs --out <file> [<base> [<head>]]
// Writes one path a line to <file> and `count=<n>` to GITHUB_OUTPUT.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  CLOSURE_GATES,
  changedFiles,
  isGlobalInput,
  matchesAny,
  referencedFiles,
} from './ci-changes.mjs';
import { modelTestFiles, selectModelFiles } from './miniature-model-tests.mjs';

const require = createRequire(import.meta.url);
const { buildFileIndex, createKeyer } = require('../jest/cached-tests.js');

// In every closure through jest.setup.js, but a test only reads whether it is
// itself listed, and Static Checks proves the list right for every test
// ("Check jest-dom skip list safety").
const NOT_AN_INPUT = 'config/jest/no-jest-dom-tests.json';

// One process chooses once, but the tests call reachedModelTests many times.
const inputsCache = new Map();

/** Each test's input files, or null for one whose imports cannot be followed. */
function inputsOf(root, tests) {
  if (!inputsCache.has(root)) {
    const keyer = createKeyer({ root, index: buildFileIndex(root), env: {} });
    const inputs = new Map();
    for (const file of tests) {
      const { closure, repoWide } = keyer.keyFor(file);
      const known = closure && !repoWide;
      const own = known
        ? new Set([...closure, ...referencedFiles(root, closure)])
        : null;
      own?.delete(NOT_AN_INPUT);
      inputs.set(file, own);
    }
    inputsCache.set(root, inputs);
  }
  return inputsCache.get(root);
}

/** An import's name for a file: no extension, and a folder for its index. */
const importName = (file) =>
  file.replace(/\.[^./]+$/, '').replace(/\/index$/, '');

/**
 * Whether changing `file` can change a test with the inputs `own`. The closure
 * is read after the change, so it cannot hold a deleted file. An import that
 * still names one resolves to nothing, which makes `own` null, or to another
 * file of the same import name, which is looked for here.
 */
function isInput(own, root, file) {
  if (own.has(file)) return true;
  if (fs.existsSync(path.join(root, file))) return false;
  const snapshotOf = file.replace(/__snapshots__\/(.*)\.snap$/, '$1');
  if (snapshotOf !== file) return own.has(snapshotOf);
  const name = importName(file);
  return [...own].some((input) => importName(input) === name);
}

/** The model tests of the pr part that `changed` can reach, and why. */
export function reachedModelTests(root, changed) {
  const all = selectModelFiles(modelTestFiles(root), { part: 'pr' });
  const everything = (reason) => ({ files: all, reason });
  const first = (test) => changed.find(test);
  const global = first(isGlobalInput);
  if (global) return everything(`global input changed: ${global}`);
  const data = first((file) => matchesAny(file, CLOSURE_GATES.miniatures.data));
  if (data) return everything(`data they read changed: ${data}`);
  const mock = first((file) => /(^|\/)__mocks__\//.test(file));
  if (mock) return everything(`a mock changed: ${mock}`);

  const inputs = inputsOf(root, all);
  const files = all.filter((file) => {
    const own = inputs.get(file);
    return (
      own === null ||
      changed.some((changedFile) => isInput(own, root, changedFile))
    );
  });
  return { files, reason: `${changed.length} changed file(s)` };
}

/** The same for a run: everything outside pull requests and on any error. */
export function modelTestsForRun(root, env, base = 'HEAD^1', head = 'HEAD') {
  const everything = (reason) => ({
    files: selectModelFiles(modelTestFiles(root), { part: 'pr' }),
    reason,
  });
  if (env.GITHUB_EVENT_NAME && env.GITHUB_EVENT_NAME !== 'pull_request')
    return everything(`event ${env.GITHUB_EVENT_NAME} runs everything`);
  try {
    return reachedModelTests(root, changedFiles(root, base, head));
  } catch (error) {
    return everything(`failing open: ${error.message}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    options: { out: { type: 'string' } },
    allowPositionals: true,
  });
  if (!values.out) throw new Error('--out <file> is required');
  const { files, reason } = modelTestsForRun(
    process.cwd(),
    process.env,
    ...positionals,
  );
  fs.writeFileSync(values.out, files.map((file) => `${file}\n`).join(''));
  console.log(`miniature model tests to run: ${files.length} (${reason})`);
  for (const file of files) console.log(`  ${file}`);
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `count=${files.length}\n`);
}
