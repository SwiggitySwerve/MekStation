#!/usr/bin/env node
/**
 * The package boundary gate; packages/README.md describes the packages.
 *
 * packages.json maps folders and files to engine, play, server and web (the
 * longest matching path wins), says what each may import, and lists the
 * finished packages. exceptions.json lists today's wrong-way imports as
 * "importer -> target", without the `src/` or `packages/<name>/src/` prefix,
 * so moving a file between roots keeps its entry.
 *
 * Fails on: a wrong-way import that is not excepted; an exception that
 * `git merge-base HEAD origin/main` does not list; any exception from a
 * finished package; a production file, or an import target, with no package;
 * a `src/` path in the map that no longer exists; a module path that exists in two of src and packages/<name>/src. Only warns
 * on an exception whose import is gone. Imports that leave src/ and packages/
 * (scripts/, public/, config/) are not checked.
 *
 * Tests and fixtures are checked only in the packages that
 * "testsChecked" in packages.json lists, by the same table, and there a
 * jest.mock or jest.requireActual of a path counts as an import of it. A test
 * never gets an exception: move it to the highest package it imports.
 *
 * Changing packages.json itself could hide a wrong-way import, so it is
 * compared with main's copy too: the package each path gets, what each package
 * may import, the finished list and the testsChecked list. Every difference is
 * printed, and the gate fails unless "changes" in packages.json lists exactly
 * those lines, so that a reviewer reads them next to the edit. Replace the list
 * with each new change; once merged it matches nothing and is ignored.
 *
 *   node scripts/qc/boundaries/check-boundaries.mjs [--write] [--root <repo>]
 *
 * --write rewrites exceptions.json from the current imports. It drops fixed
 * entries and, once main has a list, cannot add one.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openSignalStore } from '../signal-store.mjs';

const MAP = 'scripts/qc/boundaries/packages.json';
const EXCEPTIONS = 'scripts/qc/boundaries/exceptions.json';

const CODE = /\.([cm]?tsx?|jsx?|mjs|cjs)$/;
const TEST =
  /(^|\/)(__tests__|__fixtures__|__mocks__|__snapshots__|test-utils)\/|\.(test|spec)\.[a-z]+$/;
const ROOT_PREFIX = /^(src|packages\/[^/]+\/src)\//;
const SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
];

/** Whether `file` is code that ships, and not a test or fixture. */
export function isProductionFile(file) {
  return CODE.test(file) && !TEST.test(file);
}

/** Whether `file` is code that only tests use. */
const isTestFile = (file) => CODE.test(file) && TEST.test(file);

/** The package of the longest mapped path that is `file` or a folder of it. */
export function packageOf(paths, file) {
  for (let at = file; at; at = at.slice(0, Math.max(0, at.lastIndexOf('/'))))
    if (Object.hasOwn(paths, at)) return paths[at];
  return null;
}

/**
 * The file a relative or `@/` specifier names, or null. `@/` tries each alias
 * root in order, as the tsconfig fallback list does; a `.js` specifier also
 * finds its TypeScript source.
 */
export function resolveImport(from, specifier, isFile, aliasRoots = ['src']) {
  let bases;
  if (specifier.startsWith('@/'))
    bases = aliasRoots.map((root) => `${root}/${specifier.slice(2)}`);
  else if (specifier.startsWith('.'))
    bases = [path.posix.join(path.posix.dirname(from), specifier)];
  else return null;
  for (const raw of bases) {
    const base = raw.replace(/\?.*$/, '').replace(/\/$/, '');
    const source = /\.jsx?$/.test(base) ? base.replace(/\.jsx?$/, '') : null;
    const found = [
      ...SUFFIXES.map((end) => base + end),
      ...(source ? [`${source}.ts`, `${source}.tsx`] : []),
    ].find(isFile);
    if (found) return found;
  }
  return null;
}

/**
 * Every file under `dir`, repo-relative with `/`, skipping node_modules, in no
 * set order. Folders are read in parallel: on a busy disk each read waits, and
 * one after another that wait was most of the gate's time.
 */
async function walk(root, dir) {
  const absolute = path.join(root, dir);
  if (!fs.existsSync(absolute)) return [];
  const files = [];
  const visit = async (folder) => {
    const entries = await fs.promises.readdir(path.join(root, folder), {
      withFileTypes: true,
    });
    const folders = [];
    for (const entry of entries) {
      if (entry.name === 'node_modules') continue;
      const name = `${folder}/${entry.name}`;
      if (entry.isDirectory()) folders.push(name);
      else files.push(name);
    }
    await Promise.all(folders.map(visit));
  };
  await visit(dir);
  return files;
}

/** Every file of `files` and every folder that holds one. */
function filesAndFolders(files) {
  const places = new Set(files);
  for (const file of files)
    for (
      let end = file.lastIndexOf('/');
      end > 0 && !places.has(file.slice(0, end));
      end = file.lastIndexOf('/', end - 1)
    )
      places.add(file.slice(0, end));
  return places;
}

const logical = (file) => file.replace(ROOT_PREFIX, '');

/**
 * Module paths found in two roots. `a/b.ts` and `a/b/index.tsx` are both
 * `@/a/b`, so the first root silently wins over the other.
 */
function duplicates(files) {
  const seen = new Map();
  const found = [];
  for (const file of files) {
    const root = ROOT_PREFIX.exec(file)?.[1];
    if (!root) continue;
    const key = CODE.test(file)
      ? logical(file)
          .replace(/(\.d)?\.[a-z]+$/, '')
          .replace(/\/index$/, '')
      : logical(file);
    const first = seen.get(key);
    if (!first) seen.set(key, { root, file });
    else if (first.root !== root) found.push([first.file, file, key]);
  }
  return found;
}

/**
 * What `here`'s map changes against `main`'s, one line each. Comparing every
 * path either map names covers every file: a file takes its package from the
 * longest of those that holds it. A `src/` path that main maps and that moved
 * into packages/ is compared at its new place, so a pure move changes nothing.
 */
function mapChanges(main, here, places) {
  const at = (key) => {
    const holds = (place) => places.has(place);
    if (!key.startsWith('src/') || holds(key)) return key;
    const moved = Object.keys(here.paths).filter(
      (root) =>
        /^packages\/[^/]+\/src$/.test(root) && holds(`${root}/${logical(key)}`),
    );
    return moved.length === 1 ? `${moved[0]}/${logical(key)}` : key;
  };
  const changes = [];
  const compare = (what, before, after) => {
    if (before !== after) changes.push(`${what}: ${before} -> ${after}`);
  };
  const list = (names = []) => [...names].sort().join(', ') || '(nothing)';
  const keys = (of) =>
    new Set([...Object.keys(main[of]), ...Object.keys(here[of])]);
  for (const name of keys('mayImport'))
    compare(
      `mayImport ${name}`,
      list(main.mayImport[name]),
      list(here.mayImport[name]),
    );
  compare('finished', list(main.finished), list(here.finished));
  compare('testsChecked', list(main.testsChecked), list(here.testsChecked));
  for (const key of keys('paths'))
    compare(
      `paths ${key}`,
      packageOf(main.paths, key) ?? '(none)',
      packageOf(here.paths, at(key)) ?? '(none)',
    );
  return changes.sort();
}

/** Main's history is missing, so nothing can be compared with it. */
class UnreadableMain extends Error {}

/** The commits being merged into HEAD, when a merge is not committed yet. */
function mergeHeads(git) {
  const file = git(
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'MERGE_HEAD',
  ).trim();
  return fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
    : [];
}

/** Returns a reader of main's JSON files: null for one main does not have. */
function mainReader(root) {
  const git = (...args) =>
    execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  let base;
  try {
    // Before a merge is committed, HEAD alone still points at the old base.
    base = git('merge-base', 'origin/main', 'HEAD', ...mergeHeads(git)).trim();
  } catch {
    throw new UnreadableMain(
      'Cannot compare the boundary files with main: `git merge-base HEAD origin/main` failed. ' +
        'Run `git fetch origin main:refs/remotes/origin/main`, with `--unshallow` in a shallow clone.',
    );
  }
  return (file) =>
    git('ls-tree', base, '--', file).trim()
      ? JSON.parse(git('show', `${base}:${file}`))
      : null;
}

/** The sentence that tells a failing importer what it may import. */
function mayImportText(map, name) {
  const others = map.mayImport[name] ?? [];
  return others.length === 0
    ? `${name} may import nothing outside itself`
    : `${name} may import only itself, ${others.join(' and ')}`;
}

/** Runs every check on `root`; with `write`, first rewrites the exception list. */
export async function checkBoundaries(root, { write = false } = {}) {
  const signalStore = openSignalStore();
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const map = JSON.parse(read(MAP));
  const aliasRoots = JSON.parse(read('tsconfig.json')).compilerOptions.paths[
    '@/*'
  ].map((entry) => path.posix.normalize(entry.replace(/\/\*$/, '')));
  const files = (await Promise.all([walk(root, 'src'), walk(root, 'packages')]))
    .flat()
    .sort();
  const known = new Set(files);
  const isFile = (file) => known.has(file);
  const places = filesAndFolders(files);
  // Files share most of what they import, so each target is looked up once.
  const targets = new Map();
  const targetOf = (from, specifier) => {
    const key = specifier.startsWith('.')
      ? `${path.posix.dirname(from)} ${specifier}`
      : specifier;
    let target = targets.get(key);
    if (target === undefined) {
      target = resolveImport(from, specifier, isFile, aliasRoots);
      targets.set(key, target);
    }
    return target;
  };
  const errors = [];
  const warnings = [];

  const testsChecked = map.testsChecked ?? [];
  for (const name of new Set([
    ...Object.values(map.paths),
    ...map.finished,
    ...testsChecked,
  ]))
    if (!Object.hasOwn(map.mayImport, name))
      errors.push(`${MAP}: "${name}" is not a package in "mayImport".`);

  // A stale entry would silently give a renamed file the package of its folder.
  for (const mapped of Object.keys(map.paths))
    if (mapped.startsWith('src/') && !places.has(mapped))
      errors.push(
        `${MAP}: "${mapped}" (${map.paths[mapped]}) no longer exists. If it was renamed, rename the entry; if it was deleted or moved to packages/, delete the entry.`,
      );

  for (const [first, second, key] of duplicates(files))
    errors.push(
      `${second}:1: "@/${key}" exists twice: ${second} (${packageOf(map.paths, second)}) and ${first} (${packageOf(map.paths, first)}). ` +
        'One silently wins over the other. Keep one and delete the other.',
    );

  const violations = [];
  let checked = 0;
  let tests = 0;
  for (const file of files) {
    if (!ROOT_PREFIX.test(file)) continue;
    const from = packageOf(map.paths, file);
    const isTest = isTestFile(file);
    if (isTest ? !testsChecked.includes(from) : !isProductionFile(file))
      continue;
    if (isTest) tests += 1;
    else checked += 1;
    if (!from)
      errors.push(
        `${file}:1: no package. Move it into engine, play, server or web, or map its folder in ${MAP}.`,
      );
    const signals = signalStore.of(file, read(file));
    for (const { specifier, line } of [
      ...signals.imports,
      ...signals.dynamicImports,
      ...signals.typeImports,
      ...signals.jestPaths,
    ]) {
      const target = targetOf(file, specifier);
      if (!target) continue;
      const to = packageOf(map.paths, target);
      if (!to)
        errors.push(
          `${file}:${line}: ${from ?? 'no package'} imports ${target}, which has no package. Move it into a package, or map its folder in ${MAP}.`,
        );
      else if (!from || from === to || map.mayImport[from]?.includes(to))
        continue;
      else if (isTest)
        errors.push(
          `${file}:${line}: ${from} -> ${to} import of ${target} in a test. ${mayImportText(map, from)}. Move the test to ${to}, or use what ${from} has; a test gets no exception.`,
        );
      else
        violations.push({
          file,
          line,
          from,
          to,
          target,
          key: `${logical(file)} -> ${logical(target)}`,
        });
    }
  }

  signalStore.save();

  const readMain = mainReader(root);
  const mainMap = readMain(MAP);
  const changes = mainMap ? mapChanges(mainMap, map, places) : [];
  const stated = [...(map.changes ?? [])].sort();
  if (changes.length > 0 && JSON.stringify(stated) !== JSON.stringify(changes))
    errors.push(
      `${MAP}: the map differs from main. If that is intended, set this in the same file:\n` +
        `  "changes": ${JSON.stringify(changes)}`,
    );

  const list = readMain(EXCEPTIONS);
  const onMain = list && new Set(list);
  const allowed = (key) => onMain === null || onMain.has(key);
  if (write) {
    const keys = violations
      .filter(({ from, key }) => !map.finished.includes(from) && allowed(key))
      .map(({ key }) => key);
    fs.writeFileSync(
      path.join(root, EXCEPTIONS),
      `${JSON.stringify([...new Set(keys)].sort(), null, 2)}\n`,
    );
  }
  const text = read(EXCEPTIONS);
  const listed = new Set(JSON.parse(text));
  const lineOfEntry = (key) =>
    text.split('\n').findIndex((line) => line.includes(JSON.stringify(key))) +
    1;

  for (const { file, line, from, to, target, key } of violations) {
    const where = `${file}:${line}: ${from} -> ${to} import of ${target}`;
    if (map.finished.includes(from))
      errors.push(
        `${where}. ${from} is finished, so it has no exceptions. Remove the import.`,
      );
    else if (!listed.has(key) || !allowed(key))
      errors.push(
        `${where}. ${mayImportText(map, from)}. Move the shared code down, or pass it in; do not add an exception.`,
      );
  }

  const current = new Set(violations.map(({ key }) => key));
  for (const key of listed) {
    const [importer, target] = key.split(' -> ');
    // A file that is gone is looked up where it was, under src/.
    const at = (name) =>
      files.find((file) => logical(file) === name) ?? `src/${name}`;
    const from = packageOf(map.paths, at(importer));
    const to = packageOf(map.paths, at(target ?? ''));
    const where = `${EXCEPTIONS}:${lineOfEntry(key)}: "${key}" (${from} -> ${to})`;
    if (!allowed(key))
      errors.push(
        `${where} is a new entry. The list only shrinks: delete the entry and fix the import.`,
      );
    else if (map.finished.includes(from))
      errors.push(
        `${where}. ${from} is finished, so it has no exceptions. Delete the entry.`,
      );
    else if (!current.has(key))
      warnings.push(
        `${where} is fixed. Delete it: npm run qc:boundaries -- --write`,
      );
  }

  return {
    errors,
    warnings,
    changes,
    files: checked,
    tests,
    sites: violations.length,
    listed: listed.size,
  };
}

/** The command line: prints the findings and sets exit code 1 on an error. */
async function main(argv) {
  let root = process.cwd();
  let write = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--write') write = true;
    else if (argv[i] === '--root' && argv[i + 1]) root = argv[(i += 1)];
    else throw new Error(`Unknown argument ${argv[i]}`);
  }
  const result = await checkBoundaries(path.resolve(root), { write });
  for (const change of result.changes) console.log(`map change: ${change}`);
  for (const warning of result.warnings) console.warn(`warning: ${warning}`);
  for (const error of result.errors) console.error(error);
  const summary =
    `${result.files} production files, ${result.tests} test files, ` +
    `${result.sites} wrong-way imports, ` +
    `${result.listed} exceptions listed`;
  if (result.errors.length > 0) {
    console.error(
      `\nPackage boundaries FAILED: ${result.errors.length} problem(s); ${summary}.`,
    );
    process.exitCode = 1;
  } else console.log(`Package boundaries OK: ${summary}.`);
}

// realpath on both sides: a launch through a symlinked folder must still run.
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) ===
    fs.realpathSync(fileURLToPath(import.meta.url))
)
  await main(process.argv.slice(2)).catch((error) => {
    if (!(error instanceof UnreadableMain)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  });
