# Tests

## Run one package's tests

| Command               | Runs                                                                      |
| --------------------- | ------------------------------------------------------------------------- |
| `npm run test:engine` | Tests in `packages/engine`                                                |
| `npm run test:play`   | Tests in `packages/play`                                                  |
| `npm run test:server` | Tests in `packages/server`, and the tests of the API routes               |
| `npm run test:web`    | Everything else: `src/`, `scripts/`, `openspec/` and the rest of the root |
| `npm test`            | All four                                                                  |

Add Jest options after `--`, for example `npm run test:engine -- --listTests`. Each test file belongs to one package; [`test-packages.js`](../../config/jest/test-packages.js) decides which. Put a test in the highest package it imports.

On a pull request, PR Checks tests each changed package and every package that may import it. [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) decides. Shared configuration, pushes to main and the daily run test everything.

About 370 tests still sit below a package they import, so a change to only that higher package does not run them until main.

## Switch tests back on

Tests in PR Checks have been off since 2026-12-23, while the repository is split. To turn them on, in one pull request:

1. Merge `perf/slow-tests-20261222`, which makes the slow suites faster. Then run `node scripts/jest/jest-dom-usage.js --write`, because tests have moved since that list was made.
2. Start PR Checks by hand on the branch. A manual run tests everything even while the switch is off. Fix what fails.
3. In `scripts/ci/ci-changes.mjs`, set `TESTS_ON` to `true`. This is the only switch in PR Checks. It covers the package tests, the catalog and model tests, the simulation and browser tests, and the tests in Static Checks.
4. In `.github/workflows/camp01-live-adversarial.yml`, put back the `push` and `schedule` triggers that #3734 removed: `git diff c8b3cfc7e^1 c8b3cfc7e -- .github/workflows/camp01-live-adversarial.yml` shows them.

Later, when the engine rework is done, run the slow groups on pull requests again (#3729). Delete `config/jest/deferred-tests.js`, its test `scripts/__tests__/jest-deferred-tests.test.ts`, its use in `jest.config.js` and `scripts/jest/cached-tests.js`, and the step "Leave slow unrelated test groups to main" in `pr-checks.yml`.

After the first complete run, refresh the weights that balance the jobs: `npm run test:durations -- <reports>`, with the `jest-results-*.json` reports of every package job, shard and extra suite.
