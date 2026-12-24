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

### Run a section

Each package's tests are divided into named sections. Put one or more names after `--`:

```bash
npm run test:engine -- melee damage
npm run test:web -- customizer --maxWorkers=3
npm run test:engine -- shooting toHit      # within the section, only files whose path has "toHit"
```

| Command                              | Shows                                                              |
| ------------------------------------ | ------------------------------------------------------------------ |
| `npm run test:sections`              | Every section, with its number of files and its time on one worker |
| `npm run test:sections -- engine`    | The sections of one package                                        |
| `npm run test:sections -- --changed` | The commands for the sections your branch and open edits touch     |

`--changed` names the sections the changed files are in, not every section that uses them. [`test-sections.js`](../../config/jest/test-sections.js) decides the sections. Every test is in exactly one; `other` holds what no pattern names.

On a pull request, PR Checks tests each changed package and every package that may import it. [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) decides. Shared configuration, pushes to main and the daily run test everything.

One test file, `simulation-combat-integration.test.ts`, is in no package job because it is perf-sensitive ([`perf-sensitive.js`](../../config/jest/perf-sensitive.js)). PR Checks plays it at full batch counts in the step "Run full-size combat proofs" when a file it imports changes, on pushes to main and on the daily run.

Engine, play and server tests import nothing above their own package, and `npm run qc:boundaries` keeps it so. A change to a higher package therefore never needs to run them.

## Switch tests off or on

`TESTS_ON` in [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) is the only switch in PR Checks. It covers the package tests, the catalog and model tests, the simulation and browser tests, and the tests in Static Checks. While it is `false`, only a run started by hand runs them, and that run tests everything.

## Still to do

Pull requests leave the miniature model tests to main (#3729). When the models have moved to their own repository, delete `config/jest/deferred-tests.js`, its test `scripts/__tests__/jest-deferred-tests.test.ts`, its use in `jest.config.js` and `scripts/jest/cached-tests.js`, and the step "Leave the miniature model tests to main" in `pr-checks.yml`.

After the first complete run in CI, refresh the weights that balance the jobs: `npm run test:durations -- <reports>`, with the `jest-results-*.json` reports of every package job, shard and extra suite.
