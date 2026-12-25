/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this file as CommonJS */
/**
 * The package each Jest test belongs to. TEST_PACKAGE=engine|play|server|web
 * makes every Jest project keep only that package's tests (jest.config.js);
 * unset, all of them run. `npm run test:engine` and the three commands beside
 * it set it, and so do the test jobs in pr-checks.yml.
 *
 * A test belongs to the package its folder is in, by the longest folder listed.
 * The API routes stay in src/ for Next but count as server
 * (scripts/qc/boundaries/packages.json). The engine's simulation tests count as
 * play, whose CI job has room for them: a change to engine source runs the play
 * tests too. Everything else, scripts included, is web: each file is in one
 * package.
 */
const TEST_FOLDERS = {
  engine: ['packages/engine/src'],
  play: ['packages/play/src', 'packages/engine/src/simulation'],
  server: ['packages/server/src', 'src/pages/api'],
};

const TEST_PACKAGES = [...Object.keys(TEST_FOLDERS), 'web'];

const ALL_FOLDERS = Object.values(TEST_FOLDERS).flat();

/** Listed folders inside one of `folders` that another package has. */
const foldersWithin = (folders) =>
  ALL_FOLDERS.filter(
    (inner) =>
      !folders.includes(inner) &&
      folders.some((folder) => inner.startsWith(`${folder}/`)),
  );

/** The package of a repo-relative test file. */
function testPackageOf(file) {
  const owner = Object.entries(TEST_FOLDERS).find(
    ([, folders]) =>
      folders.some((folder) => file.startsWith(`${folder}/`)) &&
      !foldersWithin(folders).some((folder) => file.startsWith(`${folder}/`)),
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
  const inFolders = (folders) => `(?:${folders.join('|')})/`;
  if (name === 'web') return [`<rootDir>/${inFolders(ALL_FOLDERS)}`];
  const own = TEST_FOLDERS[name];
  const others = foldersWithin(own);
  return [
    `<rootDir>/(?!${inFolders(own)})`,
    ...(others.length ? [`<rootDir>/${inFolders(others)}`] : []),
  ];
}

module.exports = { TEST_PACKAGES, otherPackagesPatterns, testPackageOf };
