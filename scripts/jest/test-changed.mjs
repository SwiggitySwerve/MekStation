#!/usr/bin/env node
/**
 * Runs the tests that directly cover what this branch changed.
 *
 *   npm run test:changed                    changes since origin/main, open edits included
 *   npm run test:changed -- <file> ...      only these source or test files
 *   npm run test:changed -- --list          say what would run, run nothing
 *   npm run test:changed -- --bundle        a joined branch: more tests, no limit
 *
 * A test covers a changed file when it is that file, has its name in the same
 * folder (or its __tests__), or imports it. When none does, tests that import
 * it through one index file or test helper count. A file that still has no test
 * gets its section named, and a choice of more than LIMIT files runs nothing.
 *
 * `--bundle` is for several branches joined before a merge. It also takes the
 * tests that turned main red without importing a changed file: tests whose
 * helpers import it, one import further out in src/, tests that name it or read
 * the source tree, and, after a change to the engine, every engine scenario.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { flowsFor } from '../playwright/local-flows.mjs';
import { spawnInSlot } from './local-run.mjs';
import {
  changedFiles,
  CODE,
  commandsFor,
  repoFiles,
} from './test-sections.mjs';

const { aliasPaths } = createRequire(import.meta.url)(
  '../lib/package-roots.cjs',
);

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LIMIT = 25;
const SOURCE = /\.[cm]?[jt]sx?$/;
const TEST = /^(?!e2e\/|desktop\/).*\.(?:test|spec)\.[cm]?[jt]sx?$/;
/** Files that `node --test` runs instead of Jest. */
const NODE_TEST = /\.test\.[cm]js$/;
const INDEX = /(?:^|\/)index\.tsx?$/;
/** A helper, fixture or part of a test: it counts as the tests that use it. */
const TEST_PART = /(?:^|\/)__tests__\/|\.test-|\.fragment\./;
/** What a bundle may use: as much as three small runs at once. */
const BUNDLE_WORKERS = 6;
const ENGINE = /^packages\/engine\/src\//;
/** Whole battles, which rest on code all over the engine. */
const ENGINE_SCENARIO =
  /^packages\/engine\/src\/engine\/__tests__\/(?:catalog|family|.*\.scenario\.test\.ts$)/;
/** A test that lists folders and looks at source files. */
const LISTS_FILES = /\b(?:readdirSync|globSync)\b|\bls-files\b/;
const READS_SOURCE = /\.\(?\??:?[^\n]*\b(?:ts|tsx)\b|tsx\?/;
const PASSES_ON = /(?:^|\/)index\.tsx?$|\.test-(?:helpers?|support)\.tsx?$/;
/** import, export … from, import(), require() and jest.mock(); not `import type`. */
const SPECIFIER =
  /(?:\b(?:import|export)\s+(?!type\b)(?:[\w$*{}\s,]+?from\s*)?|\b(?:import|require|mock|requireActual)(?:<[^>]*>)?\(\s*)['"]([^'"\n]+)['"]/g;
const SUFFIXES = ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'].flatMap(
  (end) => (end ? [end, `/index${end}`] : [end]),
);

/** The repository files that `text`, the source of `file`, imports. */
function importsOf(file, text, known) {
  return [...text.matchAll(SPECIFIER)].flatMap(([, name]) => {
    const bases = name.startsWith('.')
      ? [path.posix.join(path.posix.dirname(file), name)]
      : name.startsWith('@/')
        ? aliasPaths(name)
        : [];
    const found = bases
      .flatMap((base) => SUFFIXES.map((suffix) => base + suffix))
      .find((candidate) => known.has(candidate));
    return found ? [found] : [];
  });
}

const stem = (file) => path.posix.basename(file).replace(/\..*$/, '');
const folder = (file) =>
  path.posix.dirname(file).replace(/(?:^|\/)__tests__$/, '');

/**
 * The tests for `changed`: a Map of test file to the reason it was chosen, and
 * the changed code files no test covers directly. `bundle` chooses more: see the
 * head of this file.
 */
export function chooseTests(changed, files, read, bundle = false) {
  const known = new Set(files);
  const tests = files.filter((file) => TEST.test(file));
  const importers = new Map();
  for (const file of files) {
    if (!bundle && !TEST.test(file) && !PASSES_ON.test(file)) continue;
    if (!SOURCE.test(file)) continue;
    for (const target of new Set(importsOf(file, read(file), known)))
      importers.set(target, [...(importers.get(target) ?? []), file]);
  }
  const importing = (file) => importers.get(file) ?? [];

  const chosen = new Map();
  const uncovered = [];
  for (const file of changed) {
    if (TEST.test(file)) {
      if (known.has(file)) chosen.set(file, 'changed itself');
      continue;
    }
    if (!CODE.test(file)) continue;
    const name = path.posix.basename(file);
    const found = [
      ...tests
        .filter(
          (test) =>
            stem(file) !== 'index' &&
            stem(test) === stem(file) &&
            folder(test) === folder(file),
        )
        .map((test) => [test, `named after ${name}`]),
      ...importing(file)
        .filter((test) => TEST.test(test))
        .map((test) => [test, `imports ${name}`]),
    ];
    if (found.length === 0)
      for (const between of importing(file).filter((f) => PASSES_ON.test(f)))
        for (const test of importing(between).filter((f) => TEST.test(f)))
          found.push([
            test,
            `imports ${name} through ${path.posix.basename(between)}`,
          ]);
    if (found.length === 0) uncovered.push(file);
    for (const [test, why] of found)
      if (!chosen.has(test)) chosen.set(test, why);
  }
  if (bundle)
    for (const [test, why] of bundleTests(changed, tests, importing, read))
      if (!chosen.has(test)) chosen.set(test, why);
  return { chosen, uncovered };
}

/** The tests a joined branch needs beyond those that cover its files directly. */
function bundleTests(changed, tests, importing, read) {
  const found = [];
  /** Every test that uses `file`, also through helpers of tests. */
  const addTestsOf = (file, why) => {
    const parts = new Set([file]);
    for (const part of parts)
      for (const by of importing(part))
        if (TEST.test(by)) found.push([by, why]);
        else if (TEST_PART.test(by)) parts.add(by);
  };
  for (const file of changed) {
    const name = path.posix.basename(file);
    addTestsOf(file, `uses ${name} through its helpers`);
    // In the engine one more step would reach nearly every test.
    if (!file.startsWith('src/') || TEST_PART.test(file)) continue;
    // An index file only passes the changed file on, so it is no step of its own.
    const same = new Set([file]);
    for (const one of same)
      for (const by of importing(one)) if (INDEX.test(by)) same.add(by);
    for (const by of new Set([...same, ...[...same].flatMap(importing)]))
      if (by !== file && !TEST_PART.test(by))
        addTestsOf(by, `reaches ${name} through ${path.posix.basename(by)}`);
  }
  const product = changed.filter(
    (file) => CODE.test(file) && !TEST.test(file) && !TEST_PART.test(file),
  );
  const names = product
    .map((file) => path.posix.basename(file))
    .filter((name) => !INDEX.test(name));
  if (product.length)
    for (const test of tests) {
      const text = read(test);
      const name = names.find((one) => text.includes(`/${one}`));
      if (name) found.push([test, `names ${name}`]);
      else if (LISTS_FILES.test(text) && READS_SOURCE.test(text))
        found.push([test, 'reads the source tree']);
    }
  if (product.some((file) => ENGINE.test(file)))
    for (const test of tests)
      if (ENGINE_SCENARIO.test(test)) found.push([test, 'an engine scenario']);
  return found;
}

function main(args) {
  const named = args.filter((arg) => !arg.startsWith('-'));
  const unknown = args.filter(
    (arg) => arg.startsWith('-') && !['--list', '--bundle'].includes(arg),
  );
  const bundle = args.includes('--bundle');
  const missing = named.filter((file) => !existsSync(path.join(ROOT, file)));
  if (unknown.length || missing.length) {
    console.error(
      `Not a file of this repository or an option: ${[...unknown, ...missing].join(' ')}`,
    );
    return 2;
  }
  const changed = named.length
    ? named.map((file) => path.posix.normalize(file))
    : changedFiles();
  const files = repoFiles().filter((file) => existsSync(path.join(ROOT, file)));
  const { chosen, uncovered } = chooseTests(
    changed,
    files,
    (file) => readFileSync(path.join(ROOT, file), 'utf8'),
    bundle,
  );

  console.log(
    `${changed.length} changed files, ${chosen.size} test files ${bundle ? 'to run' : 'cover them directly'}.`,
  );
  const tooMany = !bundle && chosen.size > LIMIT;
  if (!tooMany || args.includes('--list'))
    for (const [test, why] of chosen) console.log(`  ${test}  (${why})`);
  const specs = changed.filter((file) => /^e2e\/.*\.spec\.ts$/.test(file));
  if (specs.length)
    console.log(
      `Browser tests, not run here: npm run test:e2e -- ${specs.join(' ')}`,
    );
  const flows = flowsFor(changed);
  if (flows.length)
    console.log(
      `Browser tests of these screens, only if you need them: npm run test:e2e -- --flow <${flows.join(' | ')}>`,
    );
  if (uncovered.length) {
    console.log(`No test covers these directly:`);
    for (const file of uncovered) console.log(`  ${file}`);
    console.log('Their sections, if you need more:');
    for (const command of commandsFor(uncovered)) console.log(`  ${command}`);
  }
  if (tooMany) {
    console.log(
      `More than ${LIMIT} is not a small run, so nothing ran. Name the files you just changed (npm run test:changed -- <file> ...) or pick a section:`,
    );
    for (const command of commandsFor(changed)) console.log(`  ${command}`);
    return 2;
  }
  if (args.includes('--list')) return 0;
  if (chosen.size === 0) return uncovered.length ? 2 : 0;

  const all = [...chosen.keys()];
  const nodeTests = all.filter((file) => NODE_TEST.test(file));
  const jestTests = all.filter((file) => !NODE_TEST.test(file));
  const options = { cwd: ROOT, stdio: 'inherit' };
  const results = [];
  if (nodeTests.length)
    results.push(
      spawnSync(
        process.execPath,
        ['--test', '--test-concurrency=2', ...nodeTests],
        options,
      ),
    );
  if (jestTests.length)
    results.push(
      spawnInSlot(
        process.execPath,
        [
          path.join(ROOT, 'node_modules/jest/bin/jest.js'),
          `--maxWorkers=${bundle ? BUNDLE_WORKERS : 2}`,
          '--runTestsByPath',
          ...jestTests,
        ],
        options,
      ),
    );
  return results.every(({ status }) => status === 0) ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
