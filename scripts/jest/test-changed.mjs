#!/usr/bin/env node
/**
 * Runs the tests that directly cover what this branch changed.
 *
 *   npm run test:changed                    changes since origin/main, open edits included
 *   npm run test:changed -- <file> ...      only these source or test files
 *   npm run test:changed -- --list          say what would run, run nothing
 *
 * A test covers a changed file when it is that file, has its name in the same
 * folder (or its __tests__), or imports it. When none does, tests that import
 * it through one index file or test helper count. A file that still has no test
 * gets its section named, and a choice of more than LIMIT files runs nothing.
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
 * the changed code files no test covers directly.
 */
export function chooseTests(changed, files, read) {
  const known = new Set(files);
  const tests = files.filter((file) => TEST.test(file));
  const importers = new Map();
  for (const file of files) {
    if (!TEST.test(file) && !PASSES_ON.test(file)) continue;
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
      for (const between of importing(file).filter((f) => !TEST.test(f)))
        for (const test of importing(between).filter((f) => TEST.test(f)))
          found.push([
            test,
            `imports ${name} through ${path.posix.basename(between)}`,
          ]);
    if (found.length === 0) uncovered.push(file);
    for (const [test, why] of found)
      if (!chosen.has(test)) chosen.set(test, why);
  }
  return { chosen, uncovered };
}

function main(args) {
  const named = args.filter((arg) => !arg.startsWith('-'));
  const unknown = args.filter((arg) => arg.startsWith('-') && arg !== '--list');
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
  const { chosen, uncovered } = chooseTests(changed, files, (file) =>
    readFileSync(path.join(ROOT, file), 'utf8'),
  );

  console.log(
    `${changed.length} changed files, ${chosen.size} test files cover them directly.`,
  );
  const tooMany = chosen.size > LIMIT;
  if (!tooMany)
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
          '--maxWorkers=2',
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
