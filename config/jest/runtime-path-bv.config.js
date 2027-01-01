// Dedicated Jest config for the runtime-path BV capture (scripts/runtime-parity/path-bv/capture.jest.js).
// It sits outside the `unit` and `a11y` projects on purpose: the capture is a whole-catalog run
// launched by scripts/runtime-parity/path-bv/run.mjs, never by default test discovery, and its file name
// does not match `*.test.*`. Same SWC transform, `@/` alias and jsdom environment as `unit`.
const { SOURCE_ROOTS } = require('../../scripts/lib/package-roots.cjs');

module.exports = {
  rootDir: '../..',
  cacheDirectory: '<rootDir>/.jest-cache',
  roots: ['<rootDir>/scripts/runtime-parity/path-bv'],
  testMatch: ['<rootDir>/scripts/runtime-parity/path-bv/capture.jest.js'],
  // install-mocks first: it registers the mechBV calculator probe (and the logger/Toast mocks) before the capture
  // file or anything it imports loads, so the capture's import order (which the formatter owns) cannot load the real
  // calculator ahead of the probe. The observers still import it; the module registry returns this same instance.
  setupFilesAfterEnv: [
    '<rootDir>/scripts/runtime-parity/shared/install-mocks.js',
    '<rootDir>/jest.setup.js',
  ],
  testEnvironment: 'jsdom',
  moduleNameMapper: {
    '^@/(.*)$': SOURCE_ROOTS.map((root) => `<rootDir>/${root}/$1`),
    '^.+\\.module\\.(css|sass|scss)$':
      '<rootDir>/config/jest/css-module-proxy.js',
  },
  transform: {
    '^.+\\.(ts|tsx|js|jsx)$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', tsx: true, decorators: false },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'commonjs' },
      },
    ],
  },
  transformIgnorePatterns: require('./transform-ignore'),
  testTimeout: 1800000,
};
