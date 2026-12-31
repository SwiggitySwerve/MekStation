# Tests

## Check mechanics while optimizing

Run the same check before and after changing one action. A shared change gets both areas.

```bash
npm run test:mechanics
npm run test:mechanics -- battle
npm run test:mechanics -- campaign
npm run test:mechanics -- delivery
```

The battle checks cover initiative, turn ownership, legal and refused moves, simultaneous shots, damage, heat and resuming from a saved log. The campaign checks advance days, verify orders and payments, and exercise a roster trade through the save route and an in-memory database, including missing replies, refusal and reload.

For a change to networking or persistence, also run `delivery`. It checks a lost battle reply over a loopback WebSocket, reconnecting after a rewind or restart, a guest missing an event or its receipt, a campaign command during host replacement and a late trade save in SQLite. It also checks that a battle arriving during a failed day save stays queued and awards pilot experience once on retry.

[The runner](../../scripts/jest/test-mechanics.mjs) starts Jest once and asks it to stop after a test fails. Every selected file must report passing tests. A missing file, empty result or skipped test fails the run.

Add the test for the specific change and run the affected tests below. For a screen, check its browser flow too. When measuring speed, time the changed action and the next one separately, including the first press. Keep correctness checks independent of clock speed.

## Run the tests of what you changed

```bash
npm run test:changed                 # everything changed since origin/main, open edits included
npm run test:changed -- <file> ...   # only these files, for example the ones you just edited
npm run test:changed -- --list       # say what it would run
npm run test:changed -- --bundle     # several branches joined before a merge: more tests, no limit
```

It runs the tests named after a changed file and the tests that import it, and says why it picked each one. When that is more than 25 files it runs nothing and names the sections to pick from. It does not find a test that reaches your change only through other modules. For such a change, also run the section it belongs to. `--bundle` finds more of them: tests whose helpers use a changed file, one import further out in `src/`, tests that read the source tree, and every engine scenario after a change to the engine.

On your own machine, a whole package or everything needs `--all`. Without it the command lists the sections. At most three test runs work at once on one machine, and further ones wait. CI has none of these limits, because it sets `CI`. A bare `npx jest` that would run every test is refused too ([`jest.config.js`](../../jest.config.js)); it takes no slot, so prefer `npm run test:changed`. Name test files before `--selectProjects`: Jest reads the words after it as project names.

## Run one package's tests

| Command (add `-- --all`) | Runs                                                         |
| ------------------------ | ------------------------------------------------------------ |
| `npm run test:engine`    | Tests in `packages/engine`, except its simulation            |
| `npm run test:play`      | Tests in `packages/play`, and the engine's simulation tests  |
| `npm run test:server`    | Tests in `packages/server`, and the tests of the API routes  |
| `npm run test:web`       | Everything else: `src/`, `scripts/` and the rest of the root |
| `npm test`               | All four                                                     |

Jest options also go after `--`, for example `npm run test:engine -- --listTests`. Each test file belongs to one package; [`test-packages.js`](../../config/jest/test-packages.js) decides which. Put a test in the highest package it imports.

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

### Browser tests of one screen

`npm run test:e2e -- --flow <id>` runs the specs of one flow in [`shared-flows.json`](../../config/playwright/shared-flows.json), two at a time. `npm run test:e2e` alone lists the flows, and `npm run test:changed` names those your change touches.

### In CI

On a pull request, PR Checks tests each changed package and every package that may import it. [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) decides. Shared configuration, pushes to main and the daily run test everything.

- **Drafts** run Detect Changes and Static Checks only. The tests start when the pull request is marked ready.
- **A push to main** skips the tests when a ready pull request already passed them on exactly this code: the same files on the same main commit. [`tested-tree.mjs`](../../scripts/ci/tested-tree.mjs) decides, and any doubt runs everything. The Linux pack still runs when that pull request left it to main and the push changes what the app holds. Main then saves that run's test results as its own ([`keep-jest-results.mjs`](../../scripts/ci/keep-jest-results.mjs)), so the next pull request can reuse them. The daily run never skips.
- **Simulation Checks and Linux Pack** runs on a pull request only for desktop, packaging, compiler and simulation changes. Main and the daily run cover the rest.
- **The play tests**, with the engine's simulation tests, share a job with the catalog, combat and model tests.
- **Windows and macOS packs** are built every day by Desktop Packs. A pull request builds the Windows pack when it changes what is packed, and the macOS pack only when it changes `desktop/` or `electron-builder.yml`.

One test file, `simulation-combat-integration.test.ts`, is in no package job because it is perf-sensitive ([`perf-sensitive.js`](../../config/jest/perf-sensitive.js)). PR Checks plays it at full batch counts in the step "Run full-size combat proofs" when a file it imports changes, on pushes to main and on the daily run.

Engine, play and server tests import nothing above their own package, and `npm run qc:boundaries` keeps it so. A change to a higher package therefore never needs to run them.

## Switch tests off or on

`TESTS_ON` in [`ci-changes.mjs`](../../scripts/ci/ci-changes.mjs) is the only switch in PR Checks. It covers the package tests, the catalog and model tests, the simulation and browser tests, and the tests in Static Checks. While it is `false`, only a run started by hand runs them, and that run tests everything.

## Still to do

Pull requests leave the miniature model tests to main (#3729). When the models have moved to their own repository, delete `config/jest/deferred-tests.js`, its test `scripts/__tests__/jest-deferred-tests.test.ts`, its use in `jest.config.js` and `scripts/jest/cached-tests.js`, and the step "Leave the miniature model tests to main" in `pr-checks.yml`.

After the first complete run in CI, refresh the weights that balance the jobs: `npm run test:durations -- <reports>`, with the `jest-results-*.json` reports of every package job, shard and extra suite.
