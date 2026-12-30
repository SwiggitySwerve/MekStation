#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS CLI */
/**
 * Which test files need `@testing-library/jest-dom`?
 *
 * jest.setup.js used to import jest-dom for every test file; that import is
 * about 0.11 s of the roughly 0.30 s an empty test file costs, and most test
 * files never call one of its matchers. A test file needs jest-dom when any
 * file in its import closure names a jest-dom matcher (or imports jest-dom
 * itself), so the answer is computed over the same static import closure the
 * result cache keys on (scripts/jest/cached-tests.js).
 *
 * `config/jest/no-jest-dom-tests.json` lists the test files whose closure has no
 * such reference; jest.setup.js skips jest-dom for exactly those. The default is
 * to LOAD it, so a new test file is never affected. A matcher in a listed file
 * throws an error naming the list, and `--check` below rejects the entry.
 *
 *   node scripts/jest/jest-dom-usage.js            # print summary
 *   node scripts/jest/jest-dom-usage.js --write    # rewrite config/jest/no-jest-dom-tests.json
 *   node scripts/jest/jest-dom-usage.js --check    # reject unsafe listed entries without writing
 *
 * An edit to the list re-runs only the test files that join or leave it, and the
 * few that read the list themselves (scripts/jest/cached-tests.js).
 *
 * --check fails for listed files that disappeared, left the unit project, or
 * now need jest-dom. Unlisted free tests only produce an advisory count: new
 * tests safely load jest-dom by default and never require list regeneration.
 *
 * Every mode exits 2 without classifying when @swc/core does not load (a
 * checkout with no node_modules, a missing native binding). The closure is the
 * one @swc/jest loads: the keyer uses @swc/core to drop type-only imports and to
 * add modules named as call arguments, and without it silently falls back to a
 * different closure, which flags safe entries and frees unsafe ones.
 *
 * Every run lists, reads and judges every file; only analyzeSource's result for
 * unchanged text is reused between runs (scripts/qc/parse-store.cjs).
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { JEST_DOM_MATCHERS } = require('../../config/jest/jest-dom-skip.js');
const { srcPath } = require('../lib/package-roots.cjs');
const { openParseStore } = require('../qc/parse-store.cjs');
const {
  analyzeSource,
  buildFileIndex,
  createKeyer,
} = require('./cached-tests.js');

const ROOT = path.resolve(__dirname, '..', '..');
const LIST_FILE = path.join(ROOT, 'config', 'jest', 'no-jest-dom-tests.json');
const SETUP_ROOTS = new Set(['jest.setup.js', 'jest.setup.a11y.ts']);
const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.(?:test|spec)\.(?:js|ts|tsx)$/;

// A reference to any matcher jest-dom registers (the list the setup stubs out)
// anywhere in a closure, or an import of jest-dom itself, keeps it loaded.
const USES_JEST_DOM = new RegExp(
  `\\b(?:${JEST_DOM_MATCHERS.join('|')})\\b|@testing-library/jest-dom`,
);

/** Test files (relative, posix) in the repo's own index, excluding a11y tests. */
function listTestFiles(index) {
  return [...index.keys()]
    .filter(
      (file) =>
        TEST_FILE.test(file) &&
        !/\.a11y\.test\./.test(file) &&
        /^(?:src|scripts)\//.test(srcPath(file)),
    )
    .sort();
}

/**
 * The keyer's `analyses` for `root`, kept in the store the static gates share.
 * Each entry is keyed on all that analyzeSource gets (the text, the path and the
 * name matchers), on Node, on @swc/core's version and on the code here and in
 * cached-tests.js. Open it only where @swc/core loads: without the parser the
 * results are coarser and must not be kept.
 */
function openAnalyses(root) {
  const store = openParseStore('jest-dom-usage', [
    __filename,
    require.resolve('./cached-tests.js'),
    require.resolve('@swc/core/package.json'),
  ]);
  let nameMatchers;
  let context;
  return {
    open(matchers) {
      nameMatchers = matchers;
      context = crypto.hash(
        'sha256',
        JSON.stringify([
          process.versions.node,
          matchers.map(([matcher, prefix]) => [String(matcher), prefix]),
        ]),
      );
    },
    /** Reads the file on every call, and throws as the keyer's own read does. */
    get(rel) {
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      const fields = store.get(rel, `${context}\0${rel}\0${text}`, () =>
        Object.entries(analyzeSource(text, rel, nameMatchers)).map(
          ([name, value]) =>
            value instanceof Set ? [name, [...value], 'set'] : [name, value],
        ),
      );
      return Object.fromEntries(
        fields.map(([name, value, set]) => [
          name,
          set ? new Set(value) : value,
        ]),
      );
    },
    save: store.save,
  };
}

/** @returns {{ free: string[], needs: Map<string, string> }} needs: file -> first closure file naming jest-dom */
function classify(root = ROOT, analyses = undefined) {
  const index = buildFileIndex(root);
  const keyer = createKeyer({ root, index, env: {}, analyses });
  const textOf = new Map();
  const mentions = (file) => {
    if (!textOf.has(file)) {
      let text = '';
      try {
        text = fs.readFileSync(path.join(root, file), 'utf8');
      } catch {
        // an unreadable file cannot be shown to be free of jest-dom
        text = '@testing-library/jest-dom';
      }
      textOf.set(file, USES_JEST_DOM.test(text));
    }
    return textOf.get(file);
  };
  const free = [];
  const needs = new Map();
  for (const test of listTestFiles(index)) {
    let result;
    try {
      result = keyer.closureFor(test);
    } catch {
      needs.set(test, '(closure could not be computed)');
      continue;
    }
    if (!result.closure) {
      needs.set(test, `(unkeyable: ${result.unkeyable})`);
      continue;
    }
    // The setup roots and config/jest/ (which names every matcher to stub it)
    // are in every closure; they say nothing about this test.
    const culprit = result.closure.find(
      (file) =>
        SOURCE.test(file) &&
        !SETUP_ROOTS.has(file) &&
        !file.startsWith('config/jest/') &&
        mentions(file),
    );
    if (culprit) needs.set(test, culprit);
    else free.push(test);
  }
  return { free, needs };
}

function run(argv, root = ROOT) {
  try {
    require('@swc/core').parseSync('', { syntax: 'typescript' });
  } catch (error) {
    console.error(
      `cannot classify: @swc/core did not load (${error && error.message}); run this in a checkout with node_modules installed`,
    );
    return 2;
  }
  const analyses = openAnalyses(root);
  const { free, needs } = classify(root, analyses);
  analyses.save();
  const listFile = path.join(root, path.relative(ROOT, LIST_FILE));
  if (argv.includes('--check')) {
    const listed = new Set(JSON.parse(fs.readFileSync(listFile, 'utf8')));
    const freeSet = new Set(free);
    let unsafe = false;
    for (const file of listed) {
      let reason;
      if (!fs.existsSync(path.join(root, file))) {
        reason = 'file no longer exists';
      } else if (needs.has(file)) {
        reason = `needs jest-dom (${needs.get(file)})`;
      } else if (!freeSet.has(file)) {
        reason = 'not a unit-project test file';
      }
      if (reason) {
        console.error(`${file}: ${reason}`);
        unsafe = true;
      }
    }
    const unlisted = free.filter((file) => !listed.has(file)).length;
    console.log(
      `${unlisted} unlisted test files could skip jest-dom (run --write)`,
    );
    return unsafe ? 1 : 0;
  }

  console.log(
    JSON.stringify({
      testFiles: free.length + needs.size,
      free: free.length,
      needsJestDom: needs.size,
    }),
  );
  if (argv.includes('--write')) {
    fs.writeFileSync(listFile, JSON.stringify(free, null, 2) + '\n');
    console.log(`wrote ${path.relative(root, listFile)}`);
  }
  return 0;
}

module.exports = { classify, run };

if (require.main === module) {
  process.exitCode = run(process.argv.slice(2));
}
