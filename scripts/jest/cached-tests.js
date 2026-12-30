#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS CLI */
/**
 * Per-test-file result cache for Jest, which the test jobs in CI run, after T3 Code's
 * `test:cached`: skip a test file when an earlier run already passed with the
 * same inputs, re-run a sample of those skips to prove the cache is honest, and
 * run everything whenever there is any doubt.
 *
 * KEY. A file's key hashes (all through git blob ids, so it costs no reads):
 *   - the file and its static import closure (relative, `@/` and in-repo
 *     bare imports; jest.mock/requireActual targets; its __snapshots__ file;
 *     the Jest setup files). Type-only edges are not followed, because
 *     @swc/jest erases them without loading the module: `import type`,
 *     `export type {...} from` and the `import('x')` type, as @swc/core's AST
 *     classifies them (not by text), and only when no other occurrence of the
 *     same specifier exists in the file. Everything else still counts: a mixed
 *     `import { type A, b }`, an `import { type A }` with no value part, every
 *     import() in an expression, a mention in a string or comment. Without
 *     @swc/core, or if a file does not parse, nothing is dropped,
 *   - the "data inputs" it can read: if any closure file uses fs read APIs,
 *     the digest of every repo directory the closure names (public/data/,
 *     docs/, ...) outside its comments, or of the WHOLE repo when it names none; a file
 *     using __dirname adds its own directory, widened to the ancestor reached by
 *     the `..` segments in the file,
 *   - the whole repo when the closure spawns child processes or has a dynamic
 *     require/import or an unresolvable relative import,
 *   - the env vars it reads: process.env.NAME; process.env[X] where X is a
 *     single-binding same-file `const X = 'NAME'` (optionally `as const`); or
 *     process.env[param] inside a non-exported helper `readEnv(param)` that is
 *     only ever called, in the same file, with string literals. Plus NODE_ENV, TZ,
 *     JEST_*,
 *   - package*.json, tsconfig.json, jest.config.js, config/jest/, .env*,
 *     every __mocks__ file, the full Node version and platform. Three parts of
 *     these are left out because they cannot change a result: package.json's
 *     `scripts` (a test reaches them only by naming package.json, which makes
 *     the whole file a data input of its key, or by spawning a process, which
 *     keys the whole repo), config/jest/test-durations.json (shard and order
 *     weights), and the other files' entries in the jest-dom skip list: the
 *     setup asks that list only about the running test, so the key holds whether
 *     this file is on it. A test that reaches the list any other way keys all of it,
 *   - the selected projects and the Jest options that are keyed (--ci), in the
 *     order given. Only --ci and a few neutral options (--maxWorkers=N,
 *     --cacheDirectory=..., --json, --outputFile=..., --silent, --coverage, ...)
 *     may be passed through; any other option puts the run in 'off' mode.
 * next.config.ts is not among them: jest.config.js loads it through next/jest, but
 * no setting of it reaches a project (scripts/ci/jest-next-config.test.mjs), and one
 * that does not load fails the run before any file is skipped.
 * Files ignored by git (.env.local, fetched or generated data) are hashed too,
 * except build output, dependency directories and the files a test run itself
 * writes (GENERATED_OUTPUTS: data/, tsconfig.tsbuildinfo, ...); a symlink inside a data
 * domain makes the file unkeyable.
 *
 * FAIL OPEN. An exception while keying, a bare `process.env`, a computed
 * process.env[...] whose name is not a lone string literal or a single-binding
 * same-file string const, an unreadable cache: the file runs. Every existing
 * resolution candidate (.js and .ts) of an import joins the closure. Reads that
 * the scan cannot see (a path built from a variable in a closure that also names
 * a directory) are the one residual gap; --verify-hits and the always-uncached
 * daily run are the backstops for it.
 *
 * MODES. `use` (PR default) skips hits. `record` runs every file and still
 * records passes; it is forced on scheduled runs and --coverage, so the daily run
 * is always uncached and keeps the cache seeded. A push to main skips hits too. `off` (any
 * pass-through option that can change a result or pull in extra files, such as
 * --testTimeout or --setupFilesAfterEnv) runs everything and neither reads nor
 * writes the cache. Passes are recorded from a jest run that exited 0, and from
 * a failed one whose report fully explains the failure (failureIsExplained). A
 * file reported as failed loses its recorded pass, and a run whose report has no
 * line for a file it was given fails.
 *
 *   node scripts/jest/cached-tests.js [--project unit]... [--shard 2/6]
 *     [--verify-hits 3] [--cache-dir .jest-result-cache] [--uncached]
 *     [--filter <regex on repo path>] [--report file.json]
 *     [-- extra --flag=value jest options]
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { deferredMatcher } = require('../../config/jest/deferred-tests');
const { aliasPaths, SOURCE_ROOTS } = require('../lib/package-roots.cjs');

const KEY_VERSION = 1;
const SOURCE_EXTENSIONS = /\.(?:[cm]?[jt]sx?)$/;
const RESOLVE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
];
const SETUP_ROOTS = ['jest.setup.js', 'jest.setup.a11y.ts'];
const GLOBAL_FILES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'jest.config.js',
  'scripts/lib/package-roots.cjs', // jest.config.js reads the `@/` roots here
];
const GLOBAL_PREFIXES = ['config/jest/'];
// Under GLOBAL_PREFIXES but not a test input: the sequencer's weights only decide
// which shard runs a file and in what order (see the KEY note above).
const GLOBAL_EXCLUDED = new Set(['config/jest/test-durations.json']);
/** Whether a change of this file empties the cache: it is in every test's key. */
const inEveryKey = (file) =>
  GLOBAL_FILES.includes(file) ||
  (GLOBAL_PREFIXES.some((prefix) => file.startsWith(prefix)) &&
    !GLOBAL_EXCLUDED.has(file) &&
    file !== SKIP_LIST);
// The jest-dom skip list and the one setup file that reads it, for the path of the
// running test only. Keyed per file (see the KEY note above): most pull requests
// that add a test edit the list, and each such edit used to run every test again.
const SKIP_LIST = 'config/jest/no-jest-dom-tests.json';
const SKIP_LIST_READER = 'config/jest/jest-dom-skip.js';
// Written by createStore into every result-store directory.
const STORE_MARKER = '.cached-tests-store';
const FIXED_ENV = ['NODE_ENV', 'TZ'];
// Ignored directories (any path segment) that are build output, dependencies or
// tool state: never test inputs, and large. Every other ignored file is hashed.
const IGNORED_NOISE_SEGMENTS = new Set([
  'node_modules',
  '.next',
  'coverage',
  '.jest-cache', // compiled source, each entry named by the content it came from
  '.jest-result-cache',
  'playwright-report',
  'test-results',
  'dist',
  'out',
  'release',
  '.claude',
]);
// Jest options. Only these can be passed through with the cache on:
//  - KEYED ones change results (--ci changes missing-snapshot behaviour); they
//    go into the key in the order given;
//  - NEUTRAL ones cannot change what a test file reports.
// Any other option (--testTimeout, -t, --setupFilesAfterEnv=..., --injectGlobals,
// ...) can change a result through inputs the key cannot follow (extra files,
// order-sensitive flags), so a run that passes one is not cached at all.
const KEYED_JEST_OPTIONS = /^--ci$/;
const NEUTRAL_JEST_OPTIONS =
  /^(?:--coverage(?:=true)?|--no-coverage|--silent|--verbose|--runInBand|-i|--colors|--no-colors|--maxWorkers=\d+|--cacheDirectory=.*|--json|--outputFile=.*)$/;
const isUnsupportedJestOption = (arg) =>
  !KEYED_JEST_OPTIONS.test(arg) && !NEUTRAL_JEST_OPTIONS.test(arg);
// Source files whose fs reads are known not to touch repo inputs, so they do
// not force a whole-repo key. Add to this list only with the reason.
const HERMETIC_FS_READERS = new Set([
  // reads E2E fault sentinels from the runtime-created data/.e2e-fault dir
  'packages/server/src/lib/multiplayer/server/DurableMatchStore.ts',
  // reads back only the SQLite file it created in its own mkdtemp dir
  'packages/server/src/services/persistence/__tests__/SQLiteService.databaseNewer.test.ts',
]);

// Git-ignored files that a test run writes into the tree: the app's SQLite database
// and E2E sentinels (`data/`), the equipment validation report, and
// scenario-pack recapture output. Outputs, never inputs: see buildFileIndex.
const GENERATED_OUTPUTS = [
  /^data\//,
  /^equipment-validation-report\.json$/,
  /^\.sisyphus\/scenario-pack-recapture\//,
  /\.tsbuildinfo$/, // `npm run typecheck` is incremental and writes tsconfig.tsbuildinfo
];

const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const toPosix = (p) => p.split(path.sep).join('/');
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------------------
// Repo file index: repo path -> content digest
// ---------------------------------------------------------------------------

function hashFile(root, rel) {
  try {
    return sha(fs.readFileSync(path.join(root, rel)));
  } catch {
    return null;
  }
}

function walk(root, dir, out) {
  for (const entry of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    if (['node_modules', '.git', '.next'].includes(entry.name)) continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) out.symlinks.add(rel);
    else if (entry.isDirectory()) walk(root, rel, out);
    else if (entry.isFile()) out.set(rel, hashFile(root, rel));
  }
}

/** Record `rel` as a symlink when it is one (its target is not followed or keyed). */
function noteSymlink(root, rel, index) {
  try {
    if (fs.lstatSync(path.join(root, rel)).isSymbolicLink())
      index.symlinks.add(rel);
  } catch {
    // vanished between listing and lstat: nothing to note
  }
}

/**
 * A repo path -> digest map that counts its own changes, so a keyer can tell
 * whether what it resolved against it still holds.
 */
class FileIndex extends Map {
  version = 0;
  set(rel, digest) {
    this.version += 1;
    return super.set(rel, digest);
  }
  delete(rel) {
    this.version += 1;
    return super.delete(rel);
  }
  clear() {
    this.version += 1;
    super.clear();
  }
}

/** git blob ids for tracked files (no reads), content hashes for dirty ones. */
function buildFileIndex(root, excludePrefix = null) {
  const index = new FileIndex();
  // Symlinks are inputs whose targets this index does not follow; a key whose
  // data domain contains one is refused (see keyFor).
  index.symlinks = new Set();
  const tracked = new Set();
  let gitKnown = true;
  try {
    const git = (args) =>
      execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    for (const row of git(['ls-files', '-s', '-z']).split('\0')) {
      const match = /^(\d+) ([0-9a-f]+) \d+\t([\s\S]*)$/.exec(row);
      if (!match) continue;
      index.set(match[3], `git:${match[2]}`);
      tracked.add(match[3]);
      if (match[1] === '120000') index.symlinks.add(match[3]);
    }
    // modified, deleted and untracked-but-not-ignored files
    for (const rel of git([
      'ls-files',
      '-m',
      '-o',
      '--exclude-standard',
      '-z',
    ]).split('\0')) {
      if (!rel) continue;
      noteSymlink(root, rel, index);
      const digest = hashFile(root, rel);
      if (digest) index.set(rel, digest);
      else index.delete(rel);
    }
    // Ignored files are still inputs (.env.local, fetched or generated data).
    // Hash their contents too, except directories that are build output or
    // dependencies and are never test data.
    for (const entry of git([
      'ls-files',
      '-o',
      '-i',
      '--exclude-standard',
      '--directory',
      '-z',
    ]).split('\0')) {
      if (!entry) continue;
      if (!entry.endsWith('/')) {
        noteSymlink(root, entry, index);
        const digest = hashFile(root, entry);
        if (digest) index.set(entry, digest);
      } else if (
        !entry.split('/').some((segment) => IGNORED_NOISE_SEGMENTS.has(segment))
      ) {
        walk(root, entry.replace(/\/$/, ''), index);
      }
    }
    if (index.size === 0) throw new Error('empty git index');
  } catch {
    index.clear();
    index.symlinks.clear();
    tracked.clear();
    gitKnown = false;
    walk(root, '', index);
  }
  // Files a test run (or the app it starts) writes into the tree are outputs, not
  // inputs, and a fresh checkout, which CI keys, has none: left in, every local run
  // changed the next run's keys. Tracked files stay, edited or not, and so does anything that could not be read (null digest). Without
  // git, tracking is unknown, so nothing is dropped.
  if (gitKnown) {
    for (const file of [...index.keys()]) {
      if (!tracked.has(file) && GENERATED_OUTPUTS.some((p) => p.test(file)))
        index.delete(file);
    }
  }
  // Result caches live in the tree and must never feed keys: this
  // invocation's own (`excludePrefix`) and any other store, which createStore
  // marks with STORE_MARKER (CI runs the unit and corpus invocations, each
  // with its own --cache-dir, in one checkout).
  const excluded = excludePrefix ? [excludePrefix] : [];
  for (const file of index.keys()) {
    const slash = file.lastIndexOf('/');
    if (slash > 0 && file.slice(slash + 1) === STORE_MARKER)
      excluded.push(file.slice(0, slash + 1));
  }
  if (excluded.length > 0) {
    for (const file of [...index.keys()])
      if (excluded.some((prefix) => file.startsWith(prefix)))
        index.delete(file);
  }
  return index;
}

function createDigests(index) {
  const sorted = [...index.entries()].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const memo = new Map();
  return {
    /** digest of every file whose repo path starts with `prefix` ('' = whole repo). */
    prefix(prefix) {
      if (!memo.has(prefix)) {
        const hash = crypto.createHash('sha256');
        for (const [file, digest] of sorted) {
          if (file.startsWith(prefix)) hash.update(`${file}\0${digest}\n`);
        }
        memo.set(prefix, hash.digest('hex'));
      }
      return memo.get(prefix);
    },
    sorted,
  };
}

// ---------------------------------------------------------------------------
// Static analysis of one source file
// ---------------------------------------------------------------------------

const IMPORT_PATTERNS = [
  // any `from '<spec>'` (import/export ... from), whatever sits before it, so a
  // comment with parentheses inside the braces cannot hide the import
  /\bfrom\s*['"]([^'"\n]+)['"]/g,
  /\bimport\s*['"]([^'"\n]+)['"]/g,
  /\b(?:import|require(?:\.resolve)?|jest\.(?:mock|doMock|unmock|dontMock|requireActual|requireMock|createMockFromModule|setMock))\s*\(\s*['"]([^'"\n]+)['"]/g,
];
// Type-only edges. Jest runs @swc/jest, which erases `import type`, `export type
// ... from` and the `import('x')` TYPE (TsImportType) without loading the module,
// so they cannot change a test result (Static Checks still type-checks every PR).
// Which occurrences are type-only is decided by the same parser, not by text:
// @swc/core's AST. A specifier is dropped from a file's dependencies only when
// (a) the string literal equal to it occurs nowhere in the AST except as the
// module string of those type-only nodes, so no loader call of any shape (`jest.
// requireActual<T>('x')`, `new URL('x', ...)`, `jest.mock(`x`)`, a plain
// `require('x')`) can refer to it, and (b) every import-like occurrence of it in
// the text (IMPORT_PATTERNS, over the raw text and the comment-stripped
// variants) is one of those nodes. A value import, a mixed `import { type A, b
// }`, an `import { type A }` with no value part, a dynamic import() in an
// expression (`void import('x').Foo`, `{ k: typeof import('x') }`), a mention in
// a string or comment, and a second import of the same module all leave the
// specifier in. A module may also be loaded under another spelling than its
// type edge (`jest.requireActual<typeof import('@/x')>('./x')`), so in a parsed
// file every string literal passed to any call or `new` is resolved as an extra
// dependency (extraSpecs), and a loader whose argument is not a literal keeps
// every type-only edge of the file. If @swc/core is missing, the file does not
// parse, or the walk throws, nothing is dropped.
let swcParseSync; // undefined: not tried yet; null: unavailable
// Files worth parsing: type-only syntax, an import(), or a loader called with
// type arguments (`jest.requireActual<T>('x')`), which IMPORT_PATTERNS cannot see.
const TYPE_CANDIDATE =
  /\b(?:import|export)\s+type\b|\bimport\s*\(|\b(?:require(?:\.resolve)?|jest\s*\.\s*\w+)\s*</;
const JEST_LOADERS = new Set([
  'mock',
  'doMock',
  'unmock',
  'dontMock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
  'setMock',
]);
/**
 * Is `callee` a direct loader: `require`, `require.resolve`, `jest.<loader>`,
 * `<anything>.require` (`module.require`) or `import`?
 */
function isLoaderCallee(callee, nameOf) {
  if (callee?.type === 'Import') return true;
  if (callee?.type === 'Identifier') return callee.value === 'require';
  if (callee?.type !== 'MemberExpression') return false;
  const name = nameOf(callee);
  if (name === 'require') return true;
  if (callee.object?.type !== 'Identifier') return false;
  return callee.object.value === 'require'
    ? name === 'resolve'
    : callee.object.value === 'jest' && JEST_LOADERS.has(name);
}
// Names through which code can reach a loader without calling it directly:
// `const load = require`, `[...].map(require)`, `createRequire(url)(p)`, `eval`,
// `const { requireActual } = jest`. Any reference outside a recognised direct
// call keeps every type-only edge of the file (see looseLoader).
const LOADER_NAMES = new Set(['require', 'createRequire', 'eval', 'jest']);
// Ts* nodes that carry a runtime expression; every other Ts* node is only a type.
const TS_VALUE_NODES = new Set([
  'TsAsExpression',
  'TsNonNullExpression',
  'TsTypeAssertion',
  'TsSatisfiesExpression',
  'TsConstAssertion',
  'TsInstantiation',
  'TsParameterProperty',
  'TsEnumDeclaration',
  'TsEnumMember',
  'TsModuleDeclaration',
  'TsModuleBlock',
  'TsNamespaceDeclaration',
  'TsImportEqualsDeclaration',
  'TsExportAssignment',
  'TsExternalModuleReference',
]);

/**
 * For `text` (or null when it is not parsed): `counts` maps a specifier to its
 * number of type-only AST occurrences; `literals` maps every string literal
 * value in the file to how often it occurs, in any position; `callLiterals` is
 * every string literal passed as an argument to any call or `new`, whatever the
 * callee (these join the closure as extra dependencies); `looseLoader` says a
 * loader may be reached in a way this scan cannot follow: a direct loader call
 * whose argument is not a plain literal, or a reference to `require`,
 * `createRequire`, `eval` or `jest` that is not a recognised direct call
 * (outside type positions).
 */
function typeOnlySpecCounts(text) {
  if (!TYPE_CANDIDATE.test(text)) return null;
  if (swcParseSync === undefined) {
    try {
      swcParseSync = require('@swc/core').parseSync;
    } catch {
      swcParseSync = null;
    }
  }
  if (!swcParseSync) return null;
  let ast;
  try {
    ast = swcParseSync(text, {
      syntax: 'typescript',
      tsx: true,
      decorators: false,
    });
  } catch {
    return null;
  }
  const counts = new Map();
  const literals = new Map(); // every string (or plain template) literal, anywhere
  const callLiterals = new Set();
  const recognised = new Set(); // identifier nodes that are a direct, understood use
  let looseLoader = false;
  const bump = (map, value) => map.set(value, (map.get(value) ?? 0) + 1);
  const add = (literal) => {
    if (literal && typeof literal.value === 'string')
      bump(counts, literal.value);
  };
  /** The value of a string literal or an expression-less template, else undefined. */
  const literalValue = (expr) =>
    expr?.type === 'StringLiteral' && typeof expr.value === 'string'
      ? expr.value
      : expr?.type === 'TemplateLiteral' &&
          expr.expressions?.length === 0 &&
          expr.quasis?.length === 1
        ? (expr.quasis[0].cooked ?? expr.quasis[0].raw)
        : undefined;
  /** `x.name` or `x['name']`: the member's name when it is a plain identifier or literal. */
  const memberName = (member) =>
    member.property?.type === 'Identifier'
      ? member.property.value
      : member.property?.type === 'Computed'
        ? literalValue(member.property.expression)
        : undefined;
  const directMembers = new Set(); // `x.require('literal')` callee nodes
  const visit = (node, inType) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inType);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const type =
      inType ||
      (typeof node.type === 'string' &&
        node.type.startsWith('Ts') &&
        !TS_VALUE_NODES.has(node.type));
    const own = literalValue(node);
    if (own !== undefined) bump(literals, own);
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      const args = (node.arguments ?? []).map((arg) => arg.expression);
      for (const arg of args) {
        const value = literalValue(arg);
        if (value !== undefined) callLiterals.add(value);
      }
      if (
        node.type === 'CallExpression' &&
        isLoaderCallee(node.callee, memberName) &&
        literalValue(args[0]) === undefined
      )
        looseLoader = true;
      const callee = node.callee;
      if (node.type === 'CallExpression') {
        if (
          callee?.type === 'MemberExpression' &&
          memberName(callee) === 'require' &&
          literalValue(args[0]) !== undefined
        )
          directMembers.add(callee);
        if (callee?.type === 'Identifier' && callee.value === 'require')
          recognised.add(callee);
        if (
          callee?.type === 'MemberExpression' &&
          callee.object?.type === 'Identifier' &&
          callee.property?.type === 'Identifier' &&
          ((callee.object.value === 'require' &&
            callee.property.value === 'resolve') ||
            (callee.object.value === 'jest' &&
              JEST_LOADERS.has(callee.property.value)))
        )
          recognised.add(callee.object);
      }
    }
    if (node.type === 'MemberExpression' && !type) {
      // `module.require.bind(module)`, `module['require'](p)`, `globalThis.require`:
      // a `require` member is a loader unless it is called with a literal path
      const name = memberName(node);
      if (name === 'createRequire') looseLoader = true;
      if (name === 'require' && !directMembers.has(node)) looseLoader = true;
    }
    if (
      node.type === 'MemberExpression' &&
      node.property?.type === 'Identifier'
    ) {
      recognised.add(node.property); // a property name, not a reference
      // jest.fn, jest.spyOn, ...: not a loader
      if (
        node.object?.type === 'Identifier' &&
        node.object.value === 'jest' &&
        !JEST_LOADERS.has(node.property.value)
      )
        recognised.add(node.object);
    }
    if (
      node.type === 'Identifier' &&
      !type &&
      LOADER_NAMES.has(node.value) &&
      !recognised.has(node)
    )
      looseLoader = true;
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
      case 'ExportNamedDeclaration':
        if (node.typeOnly) add(node.source);
        break;
      case 'TsImportEqualsDeclaration':
        if (
          node.isTypeOnly &&
          node.moduleRef?.type === 'TsExternalModuleReference'
        )
          add(node.moduleRef.expression);
        break;
      case 'TsImportType':
        add(node.argument);
        break;
    }
    // Object.values would build an array for each of millions of nodes. The
    // AST is parsed JSON, so for-in sees the same own keys in the same order.
    for (const field in node) visit(node[field], type);
  };
  try {
    visit(ast, false);
  } catch {
    return null; // e.g. a RangeError on a pathologically deep tree: drop nothing
  }
  return { counts, literals, callLiterals, looseLoader };
}

/** Textual import-like occurrences of each specifier in `source`. */
function countSpecs(source) {
  const counts = new Map();
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern))
      counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
  }
  return counts;
}
// A require()/import() whose argument is not a string literal. Not preceded by
// `.` (method call) and not a typed parameter (`import(content: string)` is an
// interface method, not a load).
const DYNAMIC_LOAD = /(?<![.\w$])(?:require|import)\s*\(\s*(?!['"]|\w+\s*[:?])/;
// Comments hold example imports and prose like "legacy import (task 1.3)";
// neither may taint a file. Only comments that START a line are stripped, so
// a `/*` inside a string literal on a code line cannot hide real code. The
// specs found in raw text still join the closure either way.
const stripComments = (text) =>
  text.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^[ \t]*\/\/.*$/gm, '');
// Content reads: with no named directory in the closure these force a
// whole-repo key. Existence checks (existsSync & co) only add named
// directories when present; a bare existsSync(dir) is how code guards a
// directory it is about to create, not a data input.
const FS_READ =
  /\b(?:readFile|readFileSync|readdir|readdirSync|createReadStream|opendir|opendirSync|globSync)\b/;
const FS_EXISTS = /\b(?:statSync|lstatSync|existsSync|accessSync)\b/;
const CHILD_PROCESS = /child_process|\b(?:execSync|execFileSync|spawnSync)\b/;
const OWN_DIR = /\b(?:__dirname|__filename)\b/;
const ENV_DOT = /process\.env\??\.([A-Za-z_][A-Za-z0-9_]*)/g;
const ENV_BRACKET_OPEN = /process\.env(?:\?\.)?\[/g;
const ENV_BARE = /process\.env(?![.\[\w?])/;
// `..` as a path segment, in a quoted or template-literal string
const PARENT_SEGMENT = /\.\.(?=[\/\\'"`])/g;

/**
 * The string a `const <id> = '<literal>'` binds, only when that is the single
 * binding of <id> in the file (no let/var/function/class/import of the same
 * name) and the literal is the whole initializer (`'a' + 'b'` is refused).
 * Shadowing by a function parameter is not detected.
 */
function resolveStringConst(code, id) {
  const esc = escapeRegex(id);
  const bindings =
    code.match(
      new RegExp(`\\b(?:const|let|var|function|class)\\s+${esc}\\b`, 'g'),
    ) || [];
  const imported = new RegExp(
    `\\bimport\\b[^;]*?\\b${esc}\\b[^;]*?\\bfrom\\b`,
  ).test(code);
  if (bindings.length !== 1 || imported) return null;
  const decl = new RegExp(
    `\\bconst\\s+${esc}\\s*(?::[^=;]+)?=\\s*(['"])([^'"\\\\\\n]*)\\1\\s*(?:as\\s+const\\s*)?(?=[;\\n,)}]|$)`,
  ).exec(code);
  return decl ? decl[2] : null;
}

/** Index of the bracket that closes the one at `open` (naive depth count), or -1. */
function matchingClose(code, open) {
  const opener = code[open];
  const closer = { '(': ')', '{': '}', '[': ']' }[opener];
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === opener) depth += 1;
    else if (code[i] === closer && --depth === 0) return i;
  }
  return -1;
}

// A simple TypeScript type annotation: `string`, `string | undefined`, `Foo<Bar>[]`.
const SIMPLE_TYPE = String.raw`[A-Za-z_$][\w$.<>\[\]| ]*`;

/**
 * Every function in `code` shaped `function H(param...) {...}`,
 * `const H = (param...) => ...` or `const H = function (param...) {...}` whose
 * FIRST parameter is exactly the plain identifier `param` (no default, rest or
 * destructuring), with the source range of its body.
 */
function helpersTakingParam(code, param) {
  const found = [];
  const declaration =
    /(?:\bfunction\s+([A-Za-z_$][\w$]*)\s*|\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(function\s*)?)\(/g;
  const firstParam = new RegExp(
    `^\\s*${escapeRegex(param)}\\s*\\??\\s*(?::\\s*${SIMPLE_TYPE})?\\s*(?:,|$)`,
  );
  const typed = `^\\s*(?::\\s*${SIMPLE_TYPE})?\\s*`;
  for (const match of code.matchAll(declaration)) {
    const open = match.index + match[0].length - 1;
    const close = matchingClose(code, open);
    if (close < 0 || !firstParam.test(code.slice(open + 1, close))) continue;
    const afterParams = code.slice(close + 1);
    const block = new RegExp(`${typed}\\{`).exec(afterParams);
    const arrow = new RegExp(`${typed}=>\\s*`).exec(afterParams);
    let bodyStart;
    let bodyEnd;
    if (block && (match[1] || match[3])) {
      // function declaration, or `const H = function (...) {`
      bodyStart = close + 1 + block[0].length - 1;
      bodyEnd = matchingClose(code, bodyStart);
    } else if (arrow && match[2] && !match[3]) {
      bodyStart = close + 1 + arrow[0].length;
      if (code[bodyStart] === '{') {
        bodyEnd = matchingClose(code, bodyStart);
      } else {
        // expression body: up to the end of the statement on that line
        const stop = code.slice(bodyStart).search(/[;\n]/);
        bodyEnd = stop < 0 ? code.length : bodyStart + stop;
      }
    } else continue;
    if (bodyEnd < 0) continue;
    const name = match[1] ?? match[2];
    found.push({
      name,
      nameAt: match.index + match[0].indexOf(name),
      bodyStart,
      bodyEnd,
    });
  }
  return found;
}

/**
 * The names a small env-reading helper is called with: the read
 * `process.env[param]` at `accessIndex` must sit inside the BODY of
 * `function readEnv(param) {...}` (or `const readEnv = (param) => ...`), and is
 * resolved to the string literals of every `readEnv('LITERAL')` call in the same
 * file. Everything else is refused (null), because another file, another
 * function, a rewritten parameter or a non-literal argument could name a
 * variable this scan cannot see:
 *  - the read must be inside that helper's body (a later method or closure with
 *    its own `param` is a different read and stays unkeyable);
 *  - `param` must occur exactly once in the body, as that read's key (so no
 *    reassignment, destructuring, shadowing or other use of the parameter);
 *  - the helper has a single binding and is not exported;
 *  - every other mention of the helper is a call whose first argument is a lone
 *    string literal (passing it as a value, aliasing it, `readEnv(x)` refuse).
 */
function resolveAccessorLiterals(code, param, accessIndex) {
  const owner = helpersTakingParam(code, param).find(
    (candidate) =>
      accessIndex >= candidate.bodyStart && accessIndex < candidate.bodyEnd,
  );
  if (!owner) return null;
  const body = code.slice(owner.bodyStart, owner.bodyEnd);
  const uses = body.match(new RegExp(`\\b${escapeRegex(param)}\\b`, 'g')) || [];
  if (uses.length !== 1) return null;
  const h = escapeRegex(owner.name);
  const exported =
    new RegExp(
      `\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|let|var)\\s+${h}\\b`,
    ).test(code) ||
    new RegExp(`\\bexport\\s+default\\s+${h}\\b`).test(code) ||
    new RegExp(`\\bexport\\s*\\{[^}]*\\b${h}\\b`).test(code);
  const bindings =
    code.match(
      new RegExp(`\\b(?:const|let|var|function|class)\\s+${h}\\b`, 'g'),
    ) || [];
  if (exported || bindings.length !== 1) return null;
  const names = [];
  const call = new RegExp(`^${h}\\s*\\(\\s*(['"])([^'"\\\\\\n]+)\\1\\s*[,)]`);
  for (const mention of code.matchAll(new RegExp(`\\b${h}\\b`, 'g'))) {
    if (mention.index === owner.nameAt) continue;
    const literal = call.exec(code.slice(mention.index));
    if (!literal) return null;
    names.push(literal[2]);
  }
  return names;
}

/**
 * One matcher per repo top-level name: [regex, prefix to digest]. Naming `src`
 * also names the packages: a file that walks the source reaches every root.
 */
function buildNameMatchers(index) {
  const names = new Map(); // name -> isDirectory
  for (const file of index.keys()) {
    const slash = file.indexOf('/');
    if (slash === -1) names.set(file, names.get(file) ?? false);
    else names.set(file.slice(0, slash), true);
  }
  const packages = new Set(
    SOURCE_ROOTS.map((root) => root.split('/')[0]).filter(
      (name) => name !== 'src' && names.has(name),
    ),
  );
  return [...names].flatMap(([name, isDir]) => {
    const matcher = new RegExp(
      `(?:['"\`]|[\\\\/])${escapeRegex(name)}(?:['"\`]|[\\\\/])`,
    );
    const also = name === 'src' ? [...packages] : [];
    return [
      [matcher, isDir ? `${name}/` : name],
      ...also.map((folder) => [matcher, `${folder}/`]),
    ];
  });
}

function analyzeSource(text, rel, nameMatchers) {
  const specs = new Set();
  // raw text and text with every block comment removed: the union can only add
  // specs, so neither a comment nor over-stripping can hide an import
  const noBlocks = text.replace(/\/\*[\s\S]*?\*\//g, ' ');
  // ... and with line comments removed too, so `from // note \n './dep'` is seen
  const noComments = noBlocks.replace(/\/\/[^\n]*/g, ' ');
  for (const source of [text, noBlocks, noComments]) {
    for (const pattern of IMPORT_PATTERNS) {
      for (const match of source.matchAll(pattern)) specs.add(match[1]);
    }
  }
  const codeSpecs = new Set();
  const code = stripComments(text);
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of code.matchAll(pattern)) codeSpecs.add(match[1]);
  }
  // Type-only edges are not dependencies (see typeOnlySpecCounts): drop a
  // specifier only when the AST accounts for every textual occurrence of it.
  const typeOnly = typeOnlySpecCounts(text);
  // A loader this scan cannot follow (computed argument, or require / jest
  // used as a value) may load anything, including a module named only in a
  // type: keep every type-only edge of such a file.
  if (typeOnly && !typeOnly.looseLoader) {
    const seen = [text, noBlocks, noComments].map(countSpecs);
    for (const [spec, nodes] of typeOnly.counts) {
      if (
        typeOnly.literals.get(spec) === nodes &&
        seen[0].get(spec) === nodes &&
        seen.every((counts) => (counts.get(spec) ?? 0) <= nodes)
      ) {
        specs.delete(spec);
        codeSpecs.delete(spec);
      }
    }
  }
  const envNames = new Set();
  for (const match of text.matchAll(ENV_DOT)) envNames.add(match[1]);
  const usesFs = FS_READ.test(code);
  const tokens = new Set();
  if (usesFs || FS_EXISTS.test(code)) {
    for (const [matcher, prefix] of nameMatchers) {
      if (matcher.test(code)) tokens.add(prefix);
    }
    if (OWN_DIR.test(code)) {
      // A path built from __dirname can climb out of the directory: widen to the
      // ancestor reached by the file's `..` segments ('' = the whole repo).
      const up = (code.match(PARENT_SEGMENT) || []).length;
      const parts = path.posix
        .dirname(rel)
        .split('/')
        .filter((p) => p !== '.');
      const kept = parts.slice(0, Math.max(0, parts.length - up));
      tokens.add(kept.length === 0 ? '' : `${kept.join('/')}/`);
    }
  }
  // Every process.env[<expr>] read must name its variable unambiguously: a lone
  // string literal, or an identifier bound once to a lone string literal.
  let envUnresolved = false;
  for (const match of code.matchAll(ENV_BRACKET_OPEN)) {
    const open = match.index + match[0].length - 1;
    const end = matchingClose(code, open);
    const arg = end < 0 ? '' : code.slice(open + 1, end).trim();
    const literal = /^(['"])([^'"\\\n]+)\1$/.exec(arg);
    const identifier = /^[A-Za-z_$][\w$]*$/.test(arg);
    const name = literal
      ? literal[2]
      : identifier
        ? resolveStringConst(code, arg)
        : null;
    const viaHelper =
      !name && identifier
        ? resolveAccessorLiterals(code, arg, match.index)
        : null;
    if (name) envNames.add(name);
    else if (viaHelper) viaHelper.forEach((helped) => envNames.add(helped));
    else envUnresolved = true;
  }
  return {
    specs: [...specs],
    // string arguments of any call that the text patterns may not have seen
    // (`jest.requireActual<T>('./x')`, an aliased loader); resolved like specs
    // but never reported as unresolved imports
    extraSpecs: typeOnly ? [...typeOnly.callLiterals] : [],
    codeSpecs,
    envNames,
    envUnresolved,
    usesFs,
    tokens,
    dynamicLoad: DYNAMIC_LOAD.test(code),
    childProcess: CHILD_PROCESS.test(code),
    envBare: ENV_BARE.test(code),
  };
}

// ---------------------------------------------------------------------------
// Saved analyses
// ---------------------------------------------------------------------------

const ANALYSIS_FILE = 'analysis.json';

/** The digest buildFileIndex gives a tracked file with these bytes. */
const gitBlobDigest = (bytes) =>
  `git:${crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')}`;

/**
 * What every result of analyzeSource depends on besides the file itself: this
 * script, the parser's version and the repo's top-level names. null when the parser
 * cannot be named; then nothing is saved or reused.
 */
function analysisVersion(nameMatchers) {
  try {
    return sha(
      JSON.stringify([
        sha(fs.readFileSync(__filename)),
        require('@swc/core/package.json').version,
        process.versions.node,
        nameMatchers.map(([matcher, prefix]) => [String(matcher), prefix]),
      ]),
    );
  } catch {
    return null;
  }
}

/**
 * Keeps analyzeSource's result per file content in `dir`, so a run parses only
 * the files that changed since the restored cache was saved. An entry holds for one
 * path and one digest; a missing, damaged or older file only means parsing again.
 * `fresh` ignores what is saved, so the daily uncached run replaces it.
 */
function createAnalysisStore(dir, index, { fresh = false } = {}) {
  const file = path.join(dir, ANALYSIS_FILE);
  const used = {};
  let saved = {};
  let version = null;
  let added = 0;
  return {
    open(nameMatchers) {
      version = analysisVersion(nameMatchers);
      if (fresh) return;
      try {
        const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (version && stored.version === version) saved = stored.files;
      } catch {
        // none yet: everything is parsed
      }
    },
    get(rel) {
      const digest = index.get(rel);
      const entry = Object.hasOwn(saved, rel) ? saved[rel] : undefined;
      if (!digest || entry?.digest !== digest) return undefined;
      used[rel] = entry;
      const { info } = entry;
      return {
        ...info,
        codeSpecs: new Set(info.codeSpecs),
        envNames: new Set(info.envNames),
        tokens: new Set(info.tokens),
      };
    },
    /** `bytes` are what was analyzed: a file edited since the index was built is not kept, nor a symlink, whose digest is that of the link. */
    put(rel, info, bytes) {
      const digest = index.get(rel);
      if (!digest || (digest !== gitBlobDigest(bytes) && digest !== sha(bytes)))
        return;
      added += 1;
      used[rel] = {
        digest,
        info: {
          ...info,
          codeSpecs: [...info.codeSpecs],
          envNames: [...info.envNames],
          tokens: [...info.tokens],
        },
      };
    },
    /** Write what this run used, if it parsed anything. Without the parser the analysis is coarser: not kept. */
    save() {
      if (!version || added === 0 || swcParseSync === null) return;
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ version, files: used }));
      } catch {
        // the next run parses again
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Keyer
// ---------------------------------------------------------------------------

function createKeyer({
  root,
  index,
  env = process.env,
  nodeVersion = process.versions.node,
  execOptions = [],
  analyses,
}) {
  const digests = createDigests(index);
  // Repo top-level names count as "named data" evidence for fs-reading code.
  const nameMatchers = buildNameMatchers(index);
  analyses?.open(nameMatchers);
  const namedDirs = new Set(
    nameMatchers.map(([, prefix]) => prefix.replace(/\/$/, '')),
  );
  const analysisCache = new Map();
  const links = new Map(); // rel -> link(rel), as of index.version `linkedAt`
  let linkedAt;
  // '@/...' spec -> its resolveSpec result, as of `linkedAt`. An alias names the
  // same files in every importer; a relative spec does not, so it is not kept.
  const aliases = new Map();
  // rel -> its `["path","digest"]` in a key, as of the same index.version
  const entries = new Map();
  const rank = new Map(digests.sorted.map(([rel], i) => [rel, i]));

  /** The closure's files in path order. Ranks compare faster than paths; a file the index lacks has none. */
  function inPathOrder(closure) {
    const files = [...closure];
    const ranks = files.map((rel) => rank.get(rel));
    return ranks.includes(undefined)
      ? files.sort()
      : Array.from(Uint32Array.from(ranks).sort(), (i) => digests.sorted[i][0]);
  }

  function keyEntry(rel) {
    let entry = entries.get(rel);
    if (entry === undefined)
      entries.set(rel, (entry = JSON.stringify([rel, digestOf(rel)])));
    return entry;
  }
  const isFile = (rel) => index.has(rel);
  const digestOf = (rel) => index.get(rel) ?? hashFile(root, rel);

  function analyze(rel) {
    if (!analysisCache.has(rel)) {
      let info = null;
      if (SOURCE_EXTENSIONS.test(rel)) {
        info = analyses?.get(rel);
        if (!info) {
          const bytes = fs.readFileSync(path.join(root, rel));
          info = analyzeSource(bytes.toString('utf8'), rel, nameMatchers);
          analyses?.put(rel, info, bytes);
        }
      }
      analysisCache.set(rel, info);
    }
    return analysisCache.get(rel);
  }

  function planCandidates(spec, fromRel) {
    let bases;
    if (spec.startsWith('.'))
      bases = [path.posix.join(path.posix.dirname(fromRel), spec)];
    else if (spec.startsWith('@/')) bases = aliasPaths(spec);
    else if (namedDirs.has(spec.split('/')[0]) && spec.includes('/'))
      bases = [spec];
    else return 'external';
    // Every existing candidate joins the closure, whichever extension Jest's
    // moduleFileExtensions order would pick first (a .js and a .ts can coexist).
    return [
      ...new Set(
        bases.flatMap((base) => {
          const stem = base.replace(/\.(?:[cm]?js|jsx)$/, '');
          return [
            base,
            ...RESOLVE_EXTENSIONS.map((ext) => base + ext),
            ...RESOLVE_EXTENSIONS.map((ext) => `${stem}${ext}`),
            ...RESOLVE_EXTENSIONS.map((ext) => `${base}/index${ext}`),
          ];
        }),
      ),
    ];
  }

  function resolveSpec(spec, fromRel) {
    const known = aliases.get(spec);
    if (known !== undefined) return known;
    const candidates = planCandidates(spec, fromRel);
    if (candidates === 'external') return 'external';
    const isAlias = spec.startsWith('@/');
    let found = candidates.filter(isFile);
    // bare spec that is not an in-repo path (e.g. 'scripts' package-like name)
    if (found.length === 0)
      found = spec.startsWith('.') || isAlias ? null : 'external';
    if (isAlias) aliases.set(spec, found);
    return found;
  }

  // What one file adds to every closure that reaches it: the files its imports
  // resolve to, in order, and its reasons for a repo-wide key. null for a file
  // that is not source; `unkeyable` when the file makes a closure unkeyable.
  function linkFile(rel) {
    const info = analyze(rel);
    if (!info) return null;
    if (info.envBare)
      return { unkeyable: `${rel}: uses process.env as a whole object` };
    if (info.envUnresolved)
      return {
        unkeyable: `${rel}: reads process.env[...] with a name that is not a same-file string const`,
      };
    const why = [];
    const targets = [];
    if (info.dynamicLoad) why.push(`dynamic require/import in ${rel}`);
    if (info.childProcess) why.push(`child process in ${rel}`);
    for (const spec of info.specs) {
      const target = resolveSpec(spec, rel);
      if (target === null) {
        if (info.codeSpecs.has(spec))
          why.push(`unresolved import '${spec}' in ${rel}`);
      } else if (target !== 'external') targets.push(...target);
    }
    for (const spec of info.extraSpecs) {
      const target = resolveSpec(spec, rel);
      if (target && target !== 'external') targets.push(...target);
    }
    return {
      why,
      targets,
      readsFs: info.usesFs && !HERMETIC_FS_READERS.has(rel),
      envNames: info.envNames,
      tokens: info.tokens,
    };
  }

  // Many test closures share a file, so each is linked once. Any change to the
  // index (a competing extension added, an import removed) drops every link and alias.
  function link(rel) {
    if (index.version !== linkedAt) {
      links.clear();
      entries.clear();
      aliases.clear();
      linkedAt = index.version;
    }
    let linked = links.get(rel);
    if (linked === undefined) links.set(rel, (linked = linkFile(rel)));
    return linked;
  }

  // package.json without `scripts` (see the KEY note); the whole file if it does
  // not parse.
  const globalFileDigest = (rel) => {
    if (rel !== 'package.json' || !index.has(rel))
      return index.get(rel) ?? null;
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
      return `no-scripts:${sha(JSON.stringify({ ...pkg, scripts: undefined }))}`;
    } catch {
      return index.get(rel);
    }
  };
  // The files on the skip list, or null when it is not a readable array: then the
  // whole list stays in every key.
  const skipListed = (() => {
    try {
      const list = JSON.parse(
        fs.readFileSync(path.join(root, SKIP_LIST), 'utf8'),
      );
      return Array.isArray(list) ? new Set(list) : null;
    } catch {
      return null;
    }
  })();
  const globalPrefixDigest = (prefix) =>
    sha(
      digests.sorted
        .filter(
          ([f]) =>
            f.startsWith(prefix) &&
            !GLOBAL_EXCLUDED.has(f) &&
            !(skipListed && f === SKIP_LIST),
        )
        .map(([f, digest]) => `${f}\0${digest}\n`)
        .join(''),
    );
  const globalDigest = sha(
    JSON.stringify({
      v: KEY_VERSION,
      node: nodeVersion, // full version: a patch update can change results
      platform: `${process.platform}-${process.arch}`,
      execOptions, // order is significant for some Jest flags
      files: GLOBAL_FILES.map((f) => [f, globalFileDigest(f)]),
      env: [...index.keys()]
        .filter((f) => f.startsWith('.env'))
        .map((f) => [f, index.get(f)]),
      prefixes: GLOBAL_PREFIXES.map((p) => [p, globalPrefixDigest(p)]),
      mocks: digests.sorted.filter(([f]) => /(?:^|\/)__mocks__\//.test(f)),
    }),
  );

  const keyer = {
    /**
     * The files a test loads, in path order, and what else its key covers, without
     * building the key. The one place that decides what a closure holds and which
     * tests are refused.
     * @returns {{ closure: string[], domains: string[], envNames: Set<string>, repoWide: boolean, why: string[] } | { unkeyable: string }}
     */
    closureFor(testRel) {
      const closure = new Set();
      const queue = [testRel];
      const snapshot = `${path.posix.dirname(testRel)}/__snapshots__/${path.posix.basename(testRel)}.snap`;
      if (isFile(snapshot)) queue.push(snapshot);
      const domains = new Set();
      const envNames = new Set(FIXED_ENV);
      const why = [];
      const fsFiles = [];

      // The test's own imports first, then the setup files: what only the setup
      // reaches is known to be used the way the setup uses it.
      let inSetup = false;
      while (queue.length > 0 || !inSetup) {
        if (queue.length === 0) {
          inSetup = true;
          queue.push(...SETUP_ROOTS.filter(isFile));
          continue;
        }
        const rel = queue.pop();
        if (closure.has(rel)) continue;
        closure.add(rel);
        const linked = link(rel);
        if (!linked) continue;
        if (linked.unkeyable) return { unkeyable: linked.unkeyable };
        for (const name of linked.envNames) envNames.add(name);
        for (const reason of linked.why) why.push(reason);
        if (linked.readsFs) fsFiles.push(rel);
        for (const token of linked.tokens) domains.add(token);
        const asksAboutThisTest =
          inSetup && skipListed && rel === SKIP_LIST_READER;
        for (const target of linked.targets) {
          if (!(asksAboutThisTest && target === SKIP_LIST)) queue.push(target);
        }
      }
      if (fsFiles.length > 0 && domains.size === 0) {
        why.push(`fs reads but no named directory in ${fsFiles[0]}`);
      }
      const repoWide = why.length > 0;
      // A symlink inside a data domain points somewhere this key does not follow.
      const domainPrefixes = repoWide ? [''] : [...domains];
      for (const link of index.symlinks ?? []) {
        if (domainPrefixes.some((prefix) => link.startsWith(prefix)))
          return { unkeyable: `symlink ${link} inside a data domain` };
      }
      return {
        closure: inPathOrder(closure),
        domains: [...domains].sort(),
        envNames,
        repoWide,
        why,
      };
    },

    /** @returns {{ key: string } | { unkeyable: string }} */
    keyFor(testRel) {
      const found = keyer.closureFor(testRel);
      if (found.unkeyable) return found;
      const { closure, domains, envNames, repoWide, why } = found;
      const envEntries = [
        ...envNames,
        ...Object.keys(env).filter((n) => n.startsWith('JEST_')),
      ]
        .filter((name, i, all) => all.indexOf(name) === i)
        .sort()
        .map((name) => [name, env[name] ?? null]);
      // One JSON object, its long closure list joined from the shared entries.
      const head = JSON.stringify({
        global: globalDigest,
        test: testRel,
        skipsJestDom: skipListed?.has(testRel) ?? null,
      });
      const tail = JSON.stringify({
        domains: domains.map((d) => [d, digests.prefix(d)]),
        repo: repoWide ? digests.prefix('') : null,
        env: envEntries,
      });
      return {
        key: sha(
          `${head.slice(0, -1)},"closure":[${closure.map(keyEntry).join(',')}],${tail.slice(1)}`,
        ),
        repoWide,
        why,
        closure,
        domains,
        closureSize: closure.length,
      };
    },
  };
  return keyer;
}

// ---------------------------------------------------------------------------
// Result store
// ---------------------------------------------------------------------------

function createStore(dir) {
  // Mark the directory as a result store before any key is computed, so every
  // invocation's file index leaves it out (buildFileIndex), whatever its name.
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, STORE_MARKER),
      'cached-tests result store\n',
    );
  } catch {
    // unwritable: put() fails open later, and the dir holds no entries
  }
  const entryPath = (key) => path.join(dir, key.slice(0, 2), `${key}.json`);
  return {
    get(key) {
      try {
        const entry = JSON.parse(fs.readFileSync(entryPath(key), 'utf8'));
        return entry && entry.key === key && !entry.rejected ? entry : null;
      } catch {
        return null; // missing or corrupt: not a hit
      }
    },
    put(key, entry) {
      fs.mkdirSync(path.dirname(entryPath(key)), { recursive: true });
      fs.writeFileSync(
        entryPath(key),
        JSON.stringify({ ...entry, key, version: KEY_VERSION }),
      );
    },
    touch(key) {
      const now = new Date();
      try {
        fs.utimesSync(entryPath(key), now, now);
      } catch {
        // best effort
      }
    },
    /**
     * Reject an entry by overwriting it, not deleting it: CI restores main's
     * seed and then a PR's own entries into one directory, and a deletion
     * would let main's pass come back. A later pass on the same key records over it.
     */
    remove(key) {
      this.put(key, { rejected: true });
    },
    /** Drop entries not used for `days`; keeps the Actions cache from growing forever. */
    prune(days) {
      const cutoff = Date.now() - days * 86400000;
      let removed = 0;
      if (!fs.existsSync(dir)) return removed;
      for (const sub of fs.readdirSync(dir)) {
        const subDir = path.join(dir, sub);
        if (!fs.statSync(subDir).isDirectory()) continue;
        for (const name of fs.readdirSync(subDir)) {
          const file = path.join(subDir, name);
          if (fs.statSync(file).mtimeMs < cutoff) {
            fs.rmSync(file, { force: true });
            removed += 1;
          }
        }
      }
      return removed;
    },
  };
}

// ---------------------------------------------------------------------------
// Run orchestration (jest is injected so tests can plant results)
// ---------------------------------------------------------------------------

/** Deterministic pseudo-random order so each run/attempt verifies a different sample. */
function verifyOrder(files, seed) {
  return [...files].sort((a, b) => {
    const ra = sha(`${seed}:${a}`);
    const rb = sha(`${seed}:${b}`);
    return ra < rb ? -1 : ra > rb ? 1 : 0;
  });
}

/**
 * The lines that name a failed run's failed files, printed after Jest's output.
 * Jest ends with one line that lists every file it was given (119,000 characters
 * for 1,701 files), so the end of a CI log did not show which one failed.
 * Names at most 20 files, as given to Jest and quoted, so each stays on one line.
 */
function failureLines({ files, results, exitCode }) {
  const failed = files.filter((file) => results.get(file) === 'failed');
  const silent = files.filter((file) => !results.has(file));
  return [
    `FAILED exit=${exitCode}: ${failed.length} of ${files.length} test files reported as failed, ${silent.length} gave no result`,
    ...failed.slice(0, 20).map((file) => `FAILED ${JSON.stringify(file)}`),
    ...(failed.length > 20
      ? [`FAILED ... and ${failed.length - 20} more`]
      : []),
  ];
}

/**
 * @param execute async (files) => ({ exitCode, results: Map<repoPath, Jest's file status>,
 *   explained?: failureIsExplained of a run that exited non-zero })
 * @param mode 'use' skips hits; 'record' runs everything but still records passes
 */
async function runCached({
  files,
  keyer,
  store,
  execute,
  mode,
  verifyHits,
  seed,
  log = () => {},
}) {
  const keyed = files.map((file) => {
    if (mode === 'off') return { file };
    try {
      return { file, ...keyer.keyFor(file) };
    } catch (error) {
      return { file, unkeyable: `key error: ${error && error.message}` }; // fail open
    }
  });
  const hits =
    mode === 'use' ? keyed.filter((k) => k.key && store.get(k.key)) : [];
  const hitSet = new Set(hits.map((k) => k.file));
  const misses = keyed.filter((k) => !hitSet.has(k.file));
  for (const k of keyed.filter((x) => x.unkeyable))
    log(`not cacheable (${k.unkeyable}): ${k.file}`);
  hits.forEach((k) => store.touch(k.key));

  const report = {
    mode,
    files: files.length,
    hits: hits.length,
    executed: misses.length,
    unkeyable: keyed.filter((k) => k.unkeyable).length,
    verified: [],
    stale: [],
    exitCode: 0,
  };
  const passed = new Set(hits);

  if (misses.length > 0) {
    const run = await execute(misses.map((k) => k.file));
    report.exitCode = run.exitCode;
    // A file without a result line did not run, whatever the exit code says.
    // 'off' allows options that run none, such as --listTests.
    if (mode !== 'off') {
      for (const k of misses.filter((x) => !run.results.has(x.file))) {
        log(`no result for ${k.file}`);
        report.exitCode ||= 1;
      }
    }
    // Jest can report a suite as passed and still exit 1 (obsolete snapshot under
    // --ci, coverage threshold, open handles), and a pass from such a run must never
    // be reused. A run that failed only because other tests failed keeps its passes:
    // without them the push with the fix ran the whole job again.
    for (const k of misses) {
      if (!k.key) continue;
      const result = run.results.get(k.file);
      // Else the pass an earlier run recorded for these inputs would hide this.
      if (result === 'failed') store.remove(k.key);
      else if (result === 'passed' && (run.exitCode === 0 || run.explained)) {
        store.put(k.key, {
          file: k.file,
          passedAt: new Date().toISOString(),
        });
        passed.add(k);
      }
    }
    if (report.exitCode !== 0) {
      failureLines({
        files: misses.map((k) => k.file),
        results: run.results,
        exitCode: report.exitCode,
      }).forEach(log);
      return report; // a real failure: do not spend time verifying
    }
  }

  const sample = verifyOrder(
    hits.map((k) => k.file),
    seed,
  ).slice(0, verifyHits);
  if (sample.length > 0) {
    log(
      `verifying ${sample.length} cached result(s) without the cache: ${sample.join(', ')}`,
    );
    const rerun = await execute(sample);
    for (const file of sample) {
      report.verified.push(file);
      // A suite reported as passed by a run that exited non-zero is not a pass.
      if (rerun.exitCode !== 0 || rerun.results.get(file) !== 'passed') {
        report.stale.push(file);
        store.remove(hits.find((k) => k.file === file).key);
      }
    }
    if (report.stale.length > 0 || rerun.exitCode !== 0)
      report.exitCode = rerun.exitCode || 1;
  }
  // For main, when it skips the tests this run passed (keep-jest-results.mjs).
  if (report.exitCode === 0)
    report.passes = keyed
      .filter((k) => passed.has(k))
      .map(({ file, key }) => ({ file, key }));
  return report;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

/**
 * 'use' skips hits; 'record' runs everything but still records passes; 'off'
 * runs everything and neither reads nor writes the cache.
 */
function resolveMode({ uncached, passthrough, env }) {
  if (passthrough.some(isUnsupportedJestOption)) return 'off';
  if (uncached) return 'record';
  if (env.GITHUB_EVENT_NAME === 'schedule') return 'record';
  if (
    passthrough.some((arg) => arg === '--coverage' || arg === '--coverage=true')
  )
    return 'record';
  return 'use';
}

function jestArgs({ projects, shard, passthrough }) {
  return [
    ...projects.flatMap((p) => ['--selectProjects', p]),
    ...(shard ? [`--shard=${shard}`] : []),
    ...passthrough,
  ];
}

/** The options of a run that can change a test's result. */
function cacheExecOptions({ projects, passthrough }) {
  return [
    ...projects.map((project) => `project=${project}`),
    ...passthrough.filter((arg) => KEYED_JEST_OPTIONS.test(arg)),
  ];
}

// Windows refuses a command line over 32,767 characters, and every file to run is
// an argument: a run of more than ~450 files failed to spawn (ENAMETOOLONG) and
// reported only exit 1, so the cache could not be used locally. There the files
// go in batches under the limit; elsewhere one Jest run, as before.
const ARGV_LIMIT = process.platform === 'win32' ? 28000 : Infinity;

/** Split `files` into consecutive batches whose command line stays under `limit`. */
function batchFiles(files, fixedArgs, limit = ARGV_LIMIT) {
  const budget = limit - fixedArgs.reduce((sum, a) => sum + a.length + 3, 0);
  const batches = [];
  let current = [];
  let used = 0;
  for (const file of files) {
    const cost = file.length + 3; // separator and possible quotes
    if (current.length > 0 && used + cost > budget) {
      batches.push(current);
      current = [];
      used = 0;
    }
    current.push(file);
    used += cost;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Whether failed tests are the only reason for this run's exit code 1, so that its
 * other files did pass. Refused:
 *   - a suite that did not load or a crashed worker, an obsolete or removed snapshot,
 *     an interrupted run, and coverage, whose threshold the report does not show;
 *   - a run that may have used Jest's own process. There a test that loads a module
 *     after its file ended sets the exit code while the report calls the file passed;
 *     in a worker that is lost, for a green run too. Jest uses workers for more
 *     than 20 files and more than one worker (runJest's testSchedulerHelper).
 */
function failureIsExplained({ status, report, files, args }) {
  const workers = Number(
    args.findLast((arg) => /^--maxWorkers=\d+$/.test(arg))?.split('=')[1] ?? 0,
  );
  const { snapshot } = report;
  return (
    status === 1 &&
    files.length > 20 &&
    workers > 1 &&
    !args.some((arg) => /^(?:-i|--runInBand|--coverage.*)$/.test(arg)) &&
    report.numFailedTestSuites > 0 &&
    report.numRuntimeErrorTestSuites === 0 &&
    report.wasInterrupted === false &&
    !report.runExecError &&
    snapshot?.unchecked === 0 &&
    snapshot.filesRemoved === 0
  );
}

function createJestExecutor({
  root,
  baseArgs,
  spawn = spawnSync,
  limit = ARGV_LIMIT,
  onReport,
}) {
  const jestBin = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');
  const withoutShard = baseArgs.filter((a) => !a.startsWith('--shard'));
  return async (files) => {
    const tmp = fs.mkdtempSync(
      path.join(require('node:os').tmpdir(), 'cached-tests-'),
    );
    const out = path.join(tmp, 'report.json');
    const fixed = [
      process.execPath,
      jestBin,
      '--json',
      `--outputFile=${out}`,
      ...withoutShard,
      '--runTestsByPath',
    ];
    const results = new Map();
    let exitCode = 0;
    let explained = true; // every batch that failed is
    try {
      // A failing batch does not stop the rest: one Jest run reports every file too.
      for (const batch of batchFiles(files, fixed, limit)) {
        const result = spawn(process.execPath, fixed.slice(1).concat(batch), {
          cwd: root,
          stdio: 'inherit',
        });
        if (result.error)
          console.error(
            `[test:cached] could not start jest: ${result.error.message}`,
          );
        exitCode = exitCode || (result.status ?? 1);
        let batchExplained = result.status === 0;
        try {
          const report = JSON.parse(fs.readFileSync(out, 'utf8'));
          batchExplained ||= failureIsExplained({
            status: result.status,
            report,
            files: batch,
            args: withoutShard,
          });
          for (const test of report.testResults) {
            results.set(toPosix(path.relative(root, test.name)), test.status);
          }
          // Advisory timing collection cannot change test/cache results.
          try {
            onReport?.(report);
          } catch {
            /* reporting stays soft */
          }
        } catch {
          // no readable report: nothing is recorded, exit code still decides
        }
        explained &&= batchExplained;
        fs.rmSync(out, { force: true }); // a stale report must not stand in for the next batch
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    return { exitCode, results, explained };
  };
}

function listTests({ root, baseArgs }) {
  const jestBin = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');
  const stdout = execFileSync(
    process.execPath,
    [jestBin, '--listTests', '--json', ...baseArgs],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'inherit'],
      // Shard the whole list and drop deferred files afterwards. Dropping them
      // first moves other files to a shard that lacks their saved passes.
      env: { ...process.env, DEFER_TEST_GROUPS: '' },
    },
  );
  const line = stdout
    .split('\n')
    .reverse()
    .find((l) => l.startsWith('['));
  if (!line) throw new Error('jest --listTests --json printed no list');
  return JSON.parse(line).map((abs) => toPosix(path.relative(root, abs)));
}

async function main(argv) {
  const { parseArgs } = require('node:util');
  const split = argv.indexOf('--');
  const own = split === -1 ? argv : argv.slice(0, split);
  const passthrough = split === -1 ? [] : argv.slice(split + 1);
  if (passthrough.some((arg) => !arg.startsWith('-'))) {
    console.error(
      'test:cached: pass jest options as --flag=value after --; test paths are not supported',
    );
    return 2;
  }
  const { values } = parseArgs({
    args: own,
    options: {
      project: { type: 'string', multiple: true, default: [] },
      shard: { type: 'string' },
      'verify-hits': { type: 'string', default: '0' },
      'cache-dir': { type: 'string', default: '.jest-result-cache' },
      uncached: { type: 'boolean', default: false },
      filter: { type: 'string' },
      report: { type: 'string' },
      'prune-days': { type: 'string', default: '14' },
    },
  });
  const verifyHits = Number(values['verify-hits']);
  if (!Number.isSafeInteger(verifyHits) || verifyHits < 0) {
    console.error('test:cached: --verify-hits must be a non-negative integer');
    return 2;
  }
  const root = process.cwd();
  const mode = resolveMode({
    uncached: values.uncached,
    passthrough,
    env: process.env,
  });
  const baseArgs = jestArgs({
    projects: values.project,
    shard: values.shard,
    passthrough,
  });
  const filter = values.filter ? new RegExp(values.filter) : null;
  const isDeferred = deferredMatcher(process.env.DEFER_TEST_GROUPS);
  const files = listTests({ root, baseArgs }).filter(
    (file) => (!filter || filter.test(file)) && !isDeferred(file),
  );
  const started = Date.now();
  const timingFiles = {};
  // This CommonJS CLI consumes G2's ESM extractor only at runtime; no cycle.
  let onReport;
  try {
    const { measureJestFiles, mergeFileDurations } =
      await import('./test-file-durations.mjs');
    onReport = (raw) =>
      mergeFileDurations(timingFiles, measureJestFiles(raw, root).durations);
  } catch (error) {
    console.error(
      `[test:cached] advisory timing unavailable: ${error.message}`,
    );
  }
  const log = (line) => console.log(`[test:cached] ${line}`);
  let report;
  let store;
  let analyses;
  try {
    let keyer;
    // 'off' has no cache to set up: no store, keys or saved analyses.
    if (mode !== 'off') {
      const cacheDir = path.resolve(root, values['cache-dir']);
      store = createStore(cacheDir);
      const index = buildFileIndex(
        root,
        `${toPosix(path.relative(root, cacheDir))}/`,
      );
      analyses = createAnalysisStore(cacheDir, index, {
        fresh: mode === 'record',
      });
      keyer = createKeyer({
        root,
        index,
        execOptions: cacheExecOptions({
          projects: values.project,
          passthrough,
        }),
        analyses,
      });
    }
    report = await runCached({
      files,
      keyer,
      store,
      execute: createJestExecutor({ root, baseArgs, onReport }),
      mode,
      verifyHits,
      seed: `${process.env.GITHUB_RUN_ID || 'local'}:${process.env.GITHUB_RUN_ATTEMPT || '1'}`,
      log,
    });
  } catch (error) {
    // Keying infrastructure broke: run everything (fail open).
    console.error(
      `[test:cached] cache unavailable (${error && error.message}); running all ${files.length} files`,
    );
    const run = await createJestExecutor({ root, baseArgs })(files);
    if (run.exitCode !== 0) failureLines({ files, ...run }).forEach(log);
    return run.exitCode;
  }
  analyses?.save();
  store?.prune(Number(values['prune-days']));
  report.elapsedMs = Date.now() - started;
  report.testFiles = files;
  report.timingFiles = timingFiles;
  console.log(
    `[test:cached] mode=${report.mode} files=${report.files} cache-hits=${report.hits} executed=${report.executed} ` +
      `verified=${report.verified.length} stale=${report.stale.length} exit=${report.exitCode}`,
  );
  for (const file of report.stale)
    console.error(
      `[test:cached] STALE cached pass (fails when re-run): ${file}`,
    );
  if (values.report) {
    fs.mkdirSync(path.dirname(path.resolve(values.report)), {
      recursive: true,
    });
    fs.writeFileSync(
      values.report,
      `${JSON.stringify({ ...report, shard: values.shard ?? null }, null, 2)}\n`,
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Jest result cache (${values.shard ?? 'unsharded'}, ${report.mode})\n\n` +
        `${report.files} files: ${report.hits} skipped from cache, ${report.executed} executed ` +
        `(${report.unkeyable} not cacheable); ${report.verified.length} cached results re-run, ${report.stale.length} stale.\n`,
    );
  }
  return report.exitCode;
}

module.exports = {
  analyzeSource,
  batchFiles,
  buildFileIndex,
  createAnalysisStore,
  createJestExecutor,
  createKeyer,
  createStore,
  inEveryKey,
  jestArgs,
  listTests,
  runCached,
  resolveMode,
  verifyOrder,
};

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
