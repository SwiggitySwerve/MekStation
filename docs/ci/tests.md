# Tests

## Run one package's tests

| Command               | Runs                                                         |
| --------------------- | ------------------------------------------------------------ |
| `npm run test:engine` | Tests in `packages/engine`                                   |
| `npm run test:play`   | Tests in `packages/play`                                     |
| `npm run test:server` | Tests in `packages/server`, and the tests of the API routes  |
| `npm run test:web`    | Everything else: `src/`, `scripts/` and the rest of the root |
| `npm test`            | All four                                                     |

Add Jest options after `--`, for example `npm run test:engine -- --listTests`. Each test file belongs to one package; [`test-packages.js`](../../config/jest/test-packages.js) decides which. Put a test in the highest package it imports.

On a pull request, PR Checks tests each changed package and every package that may import it. [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) decides. Shared configuration, pushes to main and the daily run test everything.

The engine's tests import nothing above the engine, and `npm run qc:boundaries` keeps it so. Some play and server tests still import a higher package, so a change to only that package does not run them until main. When a package has none left, add it to `testsChecked` in [`packages.json`](../../scripts/qc/boundaries/packages.json).

## Switch tests off or on

`TESTS_ON` in [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) is the only switch in PR Checks. It covers the package tests, the catalog and model tests, the simulation and browser tests, and the tests in Static Checks. While it is `false`, only a run started by hand runs them, and that run tests everything.

## Still to do

When the engine rework is done, run the slow groups on pull requests again (#3729). Delete `config/jest/deferred-tests.js`, its test `scripts/__tests__/jest-deferred-tests.test.ts`, its use in `jest.config.js` and `scripts/jest/cached-tests.js`, and the step "Leave slow unrelated test groups to main" in `pr-checks.yml`.

After the first complete run in CI, refresh the weights that balance the jobs: `npm run test:durations -- <reports>`, with the `jest-results-*.json` reports of every package job, shard and extra suite.
