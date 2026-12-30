const nextJest = require('next/jest');

const {
  corpusSuites,
  toIgnorePattern,
  toTestMatch,
} = require('./config/jest/corpus-suites');
const { deferredPatterns } = require('./config/jest/deferred-tests');
const { perfSensitiveTestPatterns } = require('./config/jest/perf-sensitive');
const { otherPackagesPatterns } = require('./config/jest/test-packages');
const { otherSectionsPatterns } = require('./config/jest/test-sections');
const {
  SOURCE_ROOTS,
  inEveryRoot,
  locateAll,
} = require('./scripts/lib/package-roots.cjs');
// Node requires this ES module directly, so the rule has one owner.
const { bareRunRefusal } = require('./scripts/jest/local-run.mjs');

// A bare `npx jest` on a developer machine would run every test.
const refusal = bareRunRefusal(process.argv);
if (refusal) {
  console.error(refusal);
  process.exit(1);
}

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files
  dir: './',
});

// =============================================================================
// Shared base config (transforms + module aliases)
//
// Both the `unit` and `a11y` projects share the same SWC transform, alias
// map, and CSS-modules stub. Project-specific overrides are layered on top.
// =============================================================================

// Jest refuses a root that does not exist, and a package has none until its
// first file moves.
const sharedRoots = [...locateAll(__dirname, 'src'), 'scripts'].map(
  (dir) => `<rootDir>/${dir}`,
);

const sharedModuleNameMapper = {
  '^@/(.*)$': SOURCE_ROOTS.map((root) => `<rootDir>/${root}/$1`),
  // Handle CSS imports (with CSS modules)
  '^.+\\.module\\.(css|sass|scss)$':
    '<rootDir>/config/jest/css-module-proxy.js',
};

const sharedTransform = {
  '^.+\\.(ts|tsx|js|jsx)$': [
    '<rootDir>/config/jest/lazy-swc-transform.js',
    {
      jsc: {
        parser: { syntax: 'typescript', tsx: true, decorators: false },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'commonjs' },
    },
  ],
};

const sharedTestPathIgnorePatterns = [
  '<rootDir>/.next/',
  '<rootDir>/.claude/worktrees/',
  '<rootDir>/desktop/',
  '<rootDir>/node_modules/',
  // Only the Playwright folder: scripts/e2e/ holds unit tests.
  '<rootDir>/e2e/',
  // Every project below takes these patterns, so both settings narrow them all.
  ...otherPackagesPatterns(process.env.TEST_PACKAGE),
  ...otherSectionsPatterns(process.env.TEST_PACKAGE, process.env.TEST_SECTIONS),
];

const sharedModulePathIgnorePatterns = ['<rootDir>/.claude/worktrees/'];

const sharedCoveragePathIgnorePatterns = [
  '/node_modules/',
  '\\.fragment\\.[jt]sx?$',
];

const unitTestPathIgnorePatterns = [
  ...sharedTestPathIgnorePatterns,
  '\\.a11y\\.test\\.(ts|tsx)$',
  // Groups a pull request leaves to main during the rework; empty elsewhere.
  ...deferredPatterns(process.env.DEFER_TEST_GROUPS),
];

if (process.env.JEST_EXCLUDE_PERF_SENSITIVE === 'true') {
  unitTestPathIgnorePatterns.push(...perfSensitiveTestPatterns);
}

// JEST_SPLIT_CORPUS=true moves the whole-catalog `corpus` suites out of `unit`
// into their own project (see config/jest/corpus-suites.js). Default (unset) leaves every suite in `unit`
// and registers no extra project, so a bare `jest` runs each file exactly once
// either way.
const splitCorpus = process.env.JEST_SPLIT_CORPUS === 'true';
if (splitCorpus) {
  unitTestPathIgnorePatterns.push(...corpusSuites.map(toIgnorePattern));
}

// =============================================================================
// Unit project (existing test surface)
// =============================================================================

const unitJestConfig = {
  displayName: 'unit',
  roots: sharedRoots,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: sharedModuleNameMapper,
  testEnvironment: 'jsdom',
  // Jest passes each CommonJS module its test file's own Math as an argument.
  // A read of the global goes through the vm context, which is slow in loops.
  // own-math.js makes replacing the Math object fail, which no module would
  // see. A module may not declare a top-level `const Math`.
  setupFiles: ['<rootDir>/config/jest/own-math.js'],
  sandboxInjectedGlobals: ['Math'],
  testMatch: [
    '**/__tests__/**/*.(test|spec).(js|ts|tsx)',
    '**/*.(test|spec).(js|ts|tsx)',
  ],
  // Exclude a11y tests from the default test surface — they live in their
  // own project and run via `--selectProjects a11y`.
  testPathIgnorePatterns: unitTestPathIgnorePatterns,
  coveragePathIgnorePatterns: sharedCoveragePathIgnorePatterns,
  modulePathIgnorePatterns: sharedModulePathIgnorePatterns,
  transform: sharedTransform,
  // The body builder uses Three's ESM ConvexHull implementation, the record sheet svg-pathdata.
  transformIgnorePatterns: require('./config/jest/transform-ignore'),
};

// =============================================================================
// Corpus project (only registered when JEST_SPLIT_CORPUS=true)
//
// Same environment as `unit`; it differs only in which files it selects.
// `--selectProjects corpus` runs it alone.
// =============================================================================

const splitProject = (displayName, suites) => ({
  ...unitJestConfig,
  displayName,
  testMatch: suites.map(toTestMatch),
  testPathIgnorePatterns: sharedTestPathIgnorePatterns,
});

// =============================================================================
// A11y project (axe-based accessibility tests)
//
// Lives behind a dedicated project so:
//   • The default unit run is unaffected (no extra setup file, no axe import)
//   • CI can gate a11y separately via `npx jest --selectProjects a11y`
//   • New a11y tests are discovered automatically by the `*.a11y.test.tsx`
//     glob, without further config
// =============================================================================

const a11yJestConfig = {
  displayName: 'a11y',
  roots: sharedRoots,
  setupFilesAfterEnv: [
    '<rootDir>/jest.setup.js',
    '<rootDir>/jest.setup.a11y.ts',
  ],
  moduleNameMapper: sharedModuleNameMapper,
  testEnvironment: 'jsdom',
  testMatch: ['**/*.a11y.test.(ts|tsx)'],
  testPathIgnorePatterns: sharedTestPathIgnorePatterns,
  coveragePathIgnorePatterns: sharedCoveragePathIgnorePatterns,
  modulePathIgnorePatterns: sharedModulePathIgnorePatterns,
  transform: sharedTransform,
};

// =============================================================================
// createJestConfig is exported this way to ensure that next/jest can load
// the Next.js config which is async. Top-level `coverage*` keys live here
// (Jest treats them as global in multi-project mode); per-project settings
// live inside each entry of `projects`.
// =============================================================================

module.exports = createJestConfig({
  projects: [
    unitJestConfig,
    a11yJestConfig,
    ...(splitCorpus ? [splitProject('corpus', corpusSuites)] : []),
  ],
  // Duration-weighted `--shard` plus slowest-first ordering; weights are the
  // committed config/jest/test-durations.json (refresh: `npm run test:durations`).
  testSequencer: '<rootDir>/config/jest/duration-sequencer.js',
  // Coverage globally — applies to both projects.
  // Ratcheted on 2026-04-25 after Tier 1 BV-core invariant tests landed
  // (PR-C1: ~110 new tests for battleValue*, aerospace, engine/gyro/heat-sink/
  // armor/cost, equipmentBV, techBaseValidation). Pre-PR baseline reported
  // 67.43% statements / 58.23% branches / 60.37% functions / 69.48% lines
  // globally; new threshold sits well below the baseline to act as a true
  // ratchet without flapping on small refactors.
  collectCoverageFrom: [
    ...[
      'src/pages/api/**/*.{js,ts}',
      'src/utils/**/*.{js,ts}',
      'src/services/**/*.{js,ts}',
      'src/components/**/*.{js,ts,jsx,tsx}',
    ].flatMap(inEveryRoot),
    '!**/*.d.ts',
    '!**/*.fragment.{js,jsx,ts,tsx}',
  ],
  coverageThreshold: {
    global: {
      statements: 55,
      branches: 45,
      functions: 50,
      lines: 55,
    },
  },
  // Report formats: text, lcov (for CI), html (for browsing)
  coverageReporters: ['text', 'text-summary', 'lcov', 'html'],
});
