/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this file as CommonJS */
/**
 * The package each Jest test belongs to. TEST_PACKAGE=engine|play|server|web
 * makes every Jest project keep only that package's tests (jest.config.js);
 * unset, all of them run. `npm run test:engine` and the three commands beside
 * it set it, and so do the test jobs in pr-checks.yml.
 *
 * A test belongs to the package its folder is in. The tests of the API routes
 * stay in src/, but the routes count as server
 * (scripts/qc/boundaries/packages.json), so their tests do too. Everything
 * else, scripts and openspec included, is web: each file is in one package.
 */
const TEST_FOLDERS = {
  engine: ['packages/engine/src'],
  play: ['packages/play/src'],
  server: [
    'packages/server/src',
    'src/pages/api',
    'src/__tests__/api',
    'src/__tests__/unit/api',
  ],
};

const TEST_PACKAGES = [...Object.keys(TEST_FOLDERS), 'web'];

/** The package of a repo-relative test file. */
function testPackageOf(file) {
  const owner = Object.entries(TEST_FOLDERS).find(([, folders]) =>
    folders.some((folder) => file.startsWith(`${folder}/`)),
  );
  return owner ? owner[0] : 'web';
}

/** testPathIgnorePatterns that leave only `name`'s tests; none when it is unset. */
function otherPackagesPatterns(name) {
  if (!name) return [];
  if (!TEST_PACKAGES.includes(name))
    throw new Error(
      `TEST_PACKAGE is "${name}"; expected one of ${TEST_PACKAGES.join(', ')}`,
    );
  const folders =
    name === 'web' ? Object.values(TEST_FOLDERS).flat() : TEST_FOLDERS[name];
  const inFolders = `(?:${folders.join('|')})/`;
  return [
    name === 'web' ? `<rootDir>/${inFolders}` : `<rootDir>/(?!${inFolders})`,
  ];
}

module.exports = { TEST_PACKAGES, otherPackagesPatterns, testPackageOf };
