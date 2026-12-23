/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS config and CLI */
'use strict';

/**
 * Unit tests that a pull request leaves to main while the engine rework and the
 * repository split are under way (owner, 2026-12-23: "trim it down or cut it
 * out for now until the rework is complete"). When both are done, delete this
 * file, its use in jest.config.js and the step in pr-checks.yml.
 *
 * Nothing is lost: a push to main and the daily run never set
 * DEFER_TEST_GROUPS, so they run every group. A failure in one of these shows
 * on main instead of on the pull request.
 *
 * A group stays on a pull request that changes one of its tests or a file
 * matching `keepWhen`, and all of them stay when Jest setup or packages change. Everything about battle rules stays on every pull
 * request, however slow, and so do the guards in KEPT_TOOLING: they read `src/`,
 * and nothing else in the pull request checks the same thing.
 *
 *   node config/jest/deferred-tests.js [base]   prints DEFER_TEST_GROUPS=a,b
 *
 * Set DEFER_TEST_GROUPS=all on a local Jest run to make the same cut.
 */
const { execFileSync } = require('node:child_process');

const {
  SOURCE_ROOT_PATTERN,
  srcPath,
} = require('../../scripts/lib/package-roots.cjs');

/** Tooling tests that check product source; they run on every pull request. */
const KEPT_TOOLING = [
  'check-domain-ownership',
  'server-runtime-dependencies',
  'server-runtime-graph-guard',
  'tsrs-side-check',
  'typescript-toolchain',
];

const GROUPS = {
  models: {
    tests: [
      /^scripts\/miniatures\//,
      /^src\/components\/gameplay\/miniature[^/]*\//,
    ],
    keepWhen: [
      /miniature/i,
      /^public\/miniature/,
      /^public\/data\/(equipment|units)\//,
    ],
  },
  camp01: {
    tests: [/^scripts\/__tests__\/(run-)?camp01-/],
    keepWhen: [/camp01/i],
  },
  'save-conversion': {
    tests: [/^src\/services\/persistence\/cutover\//],
    keepWhen: [/^src\/services\/persistence\//, /^scripts\/phase[45]\//],
  },
  'record-sheets': {
    tests: [/^src\/__tests__\/service\/printing\//],
    keepWhen: [
      /^src\/services\/(printing|assets)\//,
      /^src\/utils\/construction\//,
      /^public\/(data|record-sheets)\//,
    ],
  },
  tooling: {
    tests: [
      new RegExp(
        `^scripts/__tests__/(?!(?:run-)?camp01-|(?:${KEPT_TOOLING.join('|')})\\.)`,
      ),
    ],
    keepWhen: [
      /^(scripts|config|desktop|docs|openspec|tools|\.github|\.husky)\//,
      /^[^/]+$/,
    ],
  },
};

/** Patterns name product folders as `src/...`, in whichever package they are. */
const matches = (patterns, file) => patterns.some((p) => p.test(srcPath(file)));

/** Changes that can break any test, so nothing is left to main. */
const KEEP_ALL_WHEN = [
  /^jest\.(config|setup)\.js$/,
  /^config\/jest\/[^/]+\.js$/,
  /^package(-lock)?\.json$/,
];

/** The groups a pull request with these changed files leaves to main. */
function deferredGroups(changed) {
  if (changed.some((f) => matches(KEEP_ALL_WHEN, f))) return [];
  return Object.keys(GROUPS).filter((name) => {
    const { tests, keepWhen } = GROUPS[name];
    return !changed.some((f) => matches(tests, f) || matches(keepWhen, f));
  });
}

/** The test patterns DEFER_TEST_GROUPS names; an unknown name throws. */
function deferredTests(value) {
  if (!value) return [];
  const names = value === 'all' ? Object.keys(GROUPS) : value.split(',');
  return names.flatMap((name) => {
    if (!GROUPS[name]) throw new Error(`Unknown deferred test group: ${name}`);
    return GROUPS[name].tests;
  });
}

/** Whether a repo-relative test path is deferred. */
function deferredMatcher(value) {
  const tests = deferredTests(value);
  return (file) => matches(tests, file);
}

/** The same as `testPathIgnorePatterns`, which Jest matches on full paths. */
function deferredPatterns(value) {
  return deferredTests(value).map(
    ({ source }) =>
      `<rootDir>/${source
        .replace(/^\^/, '')
        .replace(/^src(?=\\\/)/, SOURCE_ROOT_PATTERN)}`,
  );
}

module.exports = {
  GROUPS,
  deferredGroups,
  deferredMatcher,
  deferredPatterns,
};

if (require.main === module) {
  let changed;
  try {
    changed = execFileSync(
      'git',
      ['diff', '--name-only', '--no-renames', process.argv[2] ?? 'HEAD^1'],
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean);
  } catch (error) {
    // Without the list of changes, run everything.
    console.error(`No diff, so no test is deferred: ${error.message}`);
  }
  const groups = changed ? deferredGroups(changed) : [];
  console.error(`Left to main: ${groups.join(', ') || 'nothing'}`);
  console.log(`DEFER_TEST_GROUPS=${groups.join(',')}`);
}
