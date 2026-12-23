# Splitting MekStation into smaller projects, and cutting the CI

Council decision, 2026-12-22, agreed by the owner that day. Status on 2026-12-23: **steps 1, 4 and 7 are done, and the engine, play and server code is in `packages/`** (steps 8 and 9, moved in one pass). Still open: the imports in `exceptions.json`, unit test jobs per package (step 6) and a server that starts without Next. [`packages/README.md`](../../packages/README.md) describes the result. The text below is the plan as it was agreed.

The work happens on another machine. This page, [`survey.mjs`](./survey.mjs) and the package map in [`scripts/qc/boundaries/`](../../scripts/qc/boundaries/) are everything it needs. All counts are for main at `90b9321ecf`. The council's own notes stayed on the owner's PC and are not needed.

## Decision

1. Keep **one Git repository for now**. Split `src/` into four packages that each have their own tests and command: **engine**, **play**, **server** and **web**. `desktop/` is already separate.
2. **Cut the CI first.** It does not depend on the packages.
3. Give a package its own repository only after it passes the exit test at the end of this page. Today none would.

**Why not separate repositories now?** Of 1,314 changes merged in the last 60 days, 30% touched two or more of these packages. Each of those would become several linked pull requests with version bumps between them.

**This continues a decision the owner already made.** On 2026-09-23 the owner chose one repository, boundaries before moves, packages only once proven clean, a small custom boundary script in `scripts/qc/boundaries`, and an owner ruling for any growth of its exception list (`OD-repo-split-boundaries-in-place` in the September roadmap). None of it was built. This plan changes three things in it: 4 packages instead of about 12, the CI cut comes first, and the catalog move waits. It replaces units U63 to U85 of that roadmap. The rest stands, including `verbatimModuleSyntax` per finished package.

## What the owner decided (2026-12-22)

| Topic                                                            | Decision                                                                                                                                                                                                          |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What should improve first                                        | Faster, simpler CI                                                                                                                                                                                                |
| Repositories                                                     | One repository, four packages. 3D models have their own                                                                                                                                                           |
| CI budget system                                                 | Delete. Changes rule 6 in `AGENTS.md`                                                                                                                                                                             |
| Checks on the September roadmap and v2.2.0 planning files        | Delete the checks, keep the files. Changes rule 11 in `AGENTS.md`                                                                                                                                                 |
| CAMP-01 (the signed evidence run for the first campaign journey) | Delete, after moving the code others use                                                                                                                                                                          |
| Weekly CI report and stored timing history                       | Delete                                                                                                                                                                                                            |
| Slow whole-catalog tests                                         | Run on main, and on pull requests that change their inputs. A test that misses more than one failure a week moves back                                                                                            |
| Unit and equipment data                                          | Stays in Git until the packages exist, then decide. This postpones the September choice to move the BattleMech files to a fetched release. 105 of the 118 pull requests that changed game data also changed `src` |
| Feature work while folders move                                  | Keeps going. Move one or two folders at a time                                                                                                                                                                    |
| Merging                                                          | The owner approves one numbered step. Its pull requests then merge as they pass checks and review. Any change to a replay, digest or golden file still stops and goes to the owner                                |

Later on 22 December the owner asked for the old planning files to be deleted as well. The files, their checks and the v2.2.0 release step were removed the same day.

Taken from these answers, not asked separately: this page replaces units U63 to U85 of the September roadmap.

## The packages

| Package           | What it is                                                                                             | May use           | Files / lines   | Files already free |
| ----------------- | ------------------------------------------------------------------------------------------------------ | ----------------- | --------------- | ------------------ |
| `packages/engine` | The game rules: construction, combat, simulation, equipment, unit formats                              | nothing else here | 2,180 / 388,000 | 862                |
| `packages/play`   | A campaign or match in progress, with no storage, network or screen. Shared request and response types | engine            | 464 / 79,000    | 155                |
| `packages/server` | API operations, SQLite, sockets, match authority, file readers                                         | engine, play      | 538 / 109,000   | 110                |
| `src` (web)       | Screens, stores, hooks, browser storage, printing, Next pages                                          | engine, play      | 2,354 / 419,000 | 1,577              |

"Free" means the file's whole import chain, types included, already stays inside what its package may use.

- **The exact map** is `scripts/qc/boundaries/packages.json`. It covers every production file.
- **`engine/` and `simulation/` stay together.** They import each other in both directions. Merging their two battle loops would change behaviour and is not part of this work.
- **Why `play` exists.** The browser really does host campaigns and matches, so that logic cannot live in the server. It cannot live in web either, because the server uses it. Folding it into engine would roughly quadruple the imports to fix before the engine is clean.
- **Next needs `src/pages/api` where it is.** Those 105 route files stay as thin adapters that call the server package. The boundary script counts them as server.
- **Game data stays in `public/data`,** because Next, Docker and Electron all serve it from there.
- **Model tools are moving to `SwiggitySwerve/MekStation-miniatures` separately.** `scripts/miniatures` (all but the fetcher), its tests and its Nightly job leave. The miniature screens, the fetcher, the pack pin, the manifests and `preparedHardpoints.json` stay. Do not touch either set in this work.

### Where data, art and sheets go

| Thing                                        | Files stay or live in                                                                  | Code that owns it                                                                                                                        |
| -------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and equipment data (9,877 files, 77 MB) | `public/data`, in Git. Moving BattleMechs out is postponed                             | Shape and rules: engine. Reading from disk: server. Downloading: `CanonicalUnitService` in engine today, passed in later (steps 5 and 9) |
| Scripts that build the data from MegaMek     | `scripts/megameklab-conversion`, `scripts/equipment-catalog`                           | Tooling, not a package. A data change and its converter change stay in one pull request                                                  |
| 3D models                                    | `SwiggitySwerve/MekStation-miniatures`, fetched as a pinned pack                       | Showing them: web                                                                                                                        |
| MegaMek record sheet templates               | `MegaMek/mm-data`, fetched at a pinned version into `public/record-sheets`, not in Git | Loading: `src/services/assets` in web                                                                                                    |
| Our own icons, sprites and logos             | `public/icons`, `public/sprites`, in Git                                               | web                                                                                                                                      |
| Printing and PDFs                            | `src/services/printing`                                                                | web, because it draws with the browser                                                                                                   |

**Adding a new printed sheet,** such as a player or pilot sheet:

1. Rules and totals it shows come from engine, and campaign or match facts from play. The sheet does no rule maths of its own.
2. Its data type, the code that fills it, the layout and the PDF export go in their own folder under `src/services/printing`. Reuse the SVG-to-PDF step in `RecordSheetService.ts`.
3. A template we draw ourselves is committed in a new folder such as `public/sheet-templates`. Not `public/record-sheets`: Git ignores the template folders there, and they hold the fetched MegaMek files.
4. The button and preview go with the screen that offers it.

Printing can become its own package later if something other than the web app needs it, for example PDFs made on the server. That needs a drawing step that works without a browser. Today it imports one screen file, `components/spa/formatDesignation.ts`.

**Adding or changing a 3D model** happens in `SwiggitySwerve/MekStation-miniatures`, once the model tools have moved there:

1. Add the recipe, weapon mounts, credit and tests there, and build the model.
2. Publish it in a new pack release. The model files themselves are never committed to either repository, and old packs stay available.
3. One small pull request here raises the pin in `config/miniature-packs.json` and updates the two manifests, and `preparedHardpoints.json` if mounts changed. `npm run miniatures:fetch` then downloads the pack.

MekStation code changes only when a model needs something new from the app, such as a new kind of attachment. That change lands here first. Today `release.yml` does not fetch the models, so a clean release build would ship without them; that is the miniatures work's question to settle.

### How they fit together

- **Imports do not change.** `@/` keeps working and gains fallback folders in `tsconfig.json`: `"@/*": ["./src/*", "./packages/engine/src/*", "./packages/play/src/*", "./packages/server/src/*"]`. Moving `src/utils/gameplay` to `packages/engine/src/utils/gameplay` leaves every `@/utils/gameplay/...` import alone.
- **No npm workspaces, no versions, no build step.** Packages are source folders used directly. One change across packages is one commit.
- **Tested:** Next 16.2.11 built and served a small throwaway project this way with both Turbopack and webpack, including lazy imports and an API route. That project is not in the repository. The real app, dev mode, Storybook and Electron are **not** tested. Step 7 proves them before any real move.
- **One danger:** a file re-created at its old `src/` path silently wins over the moved one. The boundary script must reject any path that exists in two places.

## What is in the way

233 imports point the wrong way: 121 real, 112 types only.

| From   | To                | Real | Types |
| ------ | ----------------- | ---- | ----- |
| engine | play, server, web | 20   | 12    |
| play   | server, web       | 45   | 68    |
| server | web               | 34   | 7     |
| web    | server            | 22   | 25    |

Engine files also have 34 imports into `scripts/`, where 21 Battle Value rule files live, and 42 into `public/data`.

**Five small fixes free 2,030 of the 2,180 engine files,** counting imports, and the simulation runner is among them:

| File                                                          | Problem                                    | Fix                                                                |
| ------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| `src/services/equipment/FormulaRegistry.ts:19`                | imports browser storage                    | Pass storage in. Custom formulas must still win over built-in ones |
| `src/types/campaign/CampaignSync.ts:27`                       | type from `lib/campaign/coop`              | Move the type down                                                 |
| `src/types/interventions/GmTimeCascadeInterventionTypes.ts:1` | type from `lib/campaign`                   | Move the type down                                                 |
| `src/stores/unitStoreIdentityActions.ts`                      | plain types and helpers mixed with Zustand | Split the plain half out                                           |
| `src/lib/campaign/persistence/lifecycleReaderGate.ts`         | pure, but sits in a campaign folder        | Already mapped to engine; nothing to edit                          |

Nothing has been compiled yet; step 5 has to prove it. Counting imports also misses one thing that happens at run time: looking up a unit by id goes through `src/services/units/CanonicalUnitService.ts`, which outside a browser downloads it from the app at `localhost:3600`.

### Re-measure at any time

```sh
node docs/repository-split/survey.mjs --list engine
```

It takes a few seconds, changes nothing, and lists every wrong-way import out of the engine. `--cut <file>` ignores that file's imports, and `--cut-to <file>` ignores imports of that file, to show the result of a fix. This gives the 2,030:

```sh
node docs/repository-split/survey.mjs \
  --cut src/services/equipment/FormulaRegistry.ts \
        src/types/campaign/CampaignSync.ts \
        src/types/interventions/GmTimeCascadeInterventionTypes.ts \
  --cut-to src/stores/unitStoreIdentityActions.ts
```

Main moves by about 20 merges a day, so run it before starting each step.

## What the CI costs today

| Successful runs         | Median                                    |
| ----------------------- | ----------------------------------------- |
| Ready pull request (10) | 11.2 minutes, 64 machine-minutes, 14 jobs |
| Push to main (5)        | 14.2 minutes, 81 machine-minutes          |

- 23% of merges touch no product code, yet all four unit test jobs run for them.
- 191 files and about 58,000 lines check the CI itself, budgets, ledgers and planning documents.
- One planning test, `roadmap-loop-closure-proof.test.ts`, took 19 minutes alone on the owner's PC.
- `Lint and Test` is the only required check.

**After the cut** (estimates, not measured):

| Pull request         | Jobs now | Jobs after                                          |
| -------------------- | -------- | --------------------------------------------------- |
| Docs or tooling only | 13 to 14 | 3                                                   |
| Web only             | 14       | 9, then fewer once browser tests are chosen by area |
| Engine               | 14       | 11                                                  |

The target is about 7 minutes plus queue time. Most of the saving is machine time. An engine change will always run the tests of everything above it, so packages alone do not make the CI small.

## Steps

Each step is one or a few pull requests, leaves main working, and is worth having if the work stops there. Steps 1 to 3 can run beside steps 4 to 6.

### 0. Before starting

- Land two pieces of work first: pull request #3686 (a faster type checker; changes `package.json`, the lockfile and `pr-checks.yml`) and branch `feat/battle-replay-ux-20261222` (replay and battle screens). **On 2026-12-22 the second existed only on the owner's PC, uncommitted, so it must be pushed from there.** Until both are merged, do only the baseline below and step 4.
- The pull request that strips the model tools should land first too. It had no number or date yet; its plan belongs to the miniatures work. It edits `ci-changes.mjs`, `nightly-validation.yml`, `scripts/tsconfig.json` and the Jest weights, which steps 2, 3 and 7 also edit. Steps 1 and 4 can start without it.
- On the new machine: fresh clone, Node 22 (what CI uses), `npm ci`, then `npm run typecheck`, `npm run lint` and `npm run test:stable` on untouched main. Save the results. Later failures are compared with this.
- `AGENTS.md` rules about shared installs and memory describe the old PC. A machine with its own install per worktree does not need the junctions.

### 1. Make `Lint and Test` stand alone

_Implemented 2026-12-22. The text below describes the state before it._

Today `lint-and-test-guard`, `ci-budget-approval`, `ci-budget-label-approval` and `ci-budget-reconcile` also publish a `Lint and Test` status, and hold it at pending unless every browser job succeeded. **Skipping browser tests before fixing this would block every docs pull request.**

- Remove the budget approval steps from the `lint-and-test` job in `pr-checks.yml`, and make that job fail when the pull request is a draft.
- **In the same pull request,** delete the `const approval` check in `scripts/ci/budget-workflow.mjs`. Static Checks still runs it, and it fails when the approval step is gone. Keep `budget-approval.mjs` and `garden-approval*.mjs` until step 3, because older runs load them from main.
- Delete `ci-budget-approval`, `ci-budget-label-approval`, `ci-budget-reconcile` and `ci-budget-review-signal`.
- **Keep the small guard** that reports a failure when GitHub never creates the required job, which has happened. Cut `lint-and-test-guard.yml` down to that one step. Its script needs no budget code. Today it clears its own failure only for pushes (`event === 'push'` in `lint-and-test-guard.mjs`), so allow that for pull requests too, and drop its `requested` trigger.
- Update the tests that pin these files in the same pull request. The weekly `ci-garden` run reads a report this workflow stops producing, so expect it to fail until step 3 removes it.

_Proof, on a throwaway pull request before merging:_ a draft is red; the same commit marked ready goes green; a run with no `Lint and Test` job is still reported; a re-run clears it.

_Watch:_ open pull requests that hold an old pending status will probably need a new commit.

### 2. Stop repeated and irrelevant runs

- Remove second runs of the same tests: the detector and guard tests, the Battle Value provenance tests, and the combat suite's Jest pass. First confirm that case names and settings match. Keep the combat suite's gap checks and strict spec check. The unit jobs leave out the files in `config/jest/perf-sensitive.js`, and the performance job runs them with smaller counts, so keep one full-size run of each.
- Run unit, browser and app jobs only when product code or data changed. **Give the combat suite and whole-catalog tests their own triggers first:** a combat spec change is not "code" today, and would otherwise skip its own check. These suites are steps inside the unit jobs, so skipping a job skips them all.
- **First split `code` into product and tooling** in `ci-changes.mjs`. Today it includes all of `scripts/`, `config/` and `.github/workflows/`, so a tooling change runs every unit job. Product is `src/`, `public/`, `desktop/`, the build config, and the scripts that the app or product tests import. A tooling change then runs Static Checks only.
- Have `ci-changes.mjs` give one yes or no for the unit jobs (product, combat, corpus, roadmap or models) and one for the browser jobs (product or `e2e/`), and list both in `GATES_JSON`. The current checker rejects an "or" written in the workflow itself, and wants `GATES_JSON` in the same job order as the workflow.
- Move the repository guard tests out of the unit jobs into Static Checks. These are the 40 or so tests that read source files, docs or specs as text and import no product code. `scripts/__tests__/check-domain-ownership.test.ts` is the only place that check runs in CI, so do not lose it. Tests that read docs or specs **and** import product code stay in the unit jobs; add the paths they read to the unit trigger. `modeAvailability.docs.test.ts` and `b14FogContainment.test.ts` are two of them.
- Move the slow whole-catalog tests to main, and to pull requests that change their inputs.
- Unknown files, `pr-checks.yml` and the selection script always run everything. Today an unknown file turns on almost nothing.

_Proof:_ list the test cases before and after on the same commit. A code change runs the same product cases as before.

### 3. Delete the machinery

Wait until open pull requests have refreshed, because older runs load main's copy of the approval script.

| Delete                                                | Size                         | What is lost                                                                            |
| ----------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------- |
| Budget scripts and config                             | 32 files, 10,800 lines       | Approval for raising job time limits; count warnings. Each job keeps its own time limit |
| `ci-garden.yml` and `garden-*`                        | 16 files, 3,400 lines        | A weekly report                                                                         |
| `ci-report*`, `ci-metrics*`, `ci-observation*`        | 9 files, 2,500 lines         | Timing history. GitHub still keeps job times                                            |
| Tests that pin workflow wording, and `qc:openspec-ci` | about 15 files               | A wording alarm on workflow edits                                                       |
| Roadmap and v2.2.0 checks                             | includes the 19-minute test  | Old planning files can go stale                                                         |
| CAMP-01 workflow and tests, **after** the step below  | about 60 files, 14,000 lines | Its evidence stops refreshing                                                           |
| `verify*` npm scripts nobody uses                     | about 50                     | Check each one for use by hand first                                                    |

**CAMP-01 code runs in every browser job.** `scripts/playwright/run-playwright.mjs` imports four `camp01-*` files. So do `e2e/helpers/uxWalkthrough.ts`, `scripts/qc/run-ux-walkthrough.mjs`, `scripts/qc/run-viewport-sweep.mjs` and `scripts/ci/runner-drift.mjs`. Move what they use into plainly named files, or remove those branches from them, before deleting anything.

**Keep what others use:**

- `budget-aggregate.mjs` is the `Lint and Test` check itself, and `mac-retry-gate.mjs` uses it. Move it and its job list to a plainly named file.
- `budget-workflow.mjs` also reads workflow files for ten other tests, such as `unit-shards` and `storybook-gate`. Move that reader out.
- The release workflow runs `budget-artifacts.mjs`, which needs `budget-config.mjs`, `budget-census.mjs` and `zip.mjs`.
- The parity workflows need `ci-report-github.mjs` and whatever it imports.
- `release.yml` runs `generate-v220-steps.mjs` for v2.2 releases. Remove that step or keep the script and its data.
- `scripts/next/run-dev.mjs` uses `scripts/qc/machine-idle.mjs`.
- `openspec-ci-contracts.mjs` reads `budget-config.mjs`. Delete the two together or keep both.

Search for importers of each file before deleting it. This list came from reading, and main moves.

Then turn the Nightly schedule back on for main. It has only run by hand, and 15 of its last 30 runs failed.

### 4. Add the boundary gate

- New `scripts/qc/boundaries/`, seeded from `packages.json` and `survey.mjs`. Run it in Static Checks and before each commit.
- It fails on a new wrong-way import, a file with no package, or a path that exists in two roots. It covers type imports, re-exports, `import()` and `require`.
- Today's exceptions are a frozen list that only shrinks. A fixed exception only warns, so two merges at once cannot break main. A finished package gets none.
- **Keep the existing import rules** in `scripts/qc/check-agent-invariants.mjs`, `scripts/qc/check-domain-ownership.ts` and `src/kernel/__tests__/KernelBoundary.test.ts`. Most are finer than four packages can express. For example, battle screens may not import the engine at all, and the server may not import React. Remove an old rule only when the new gate rejects the same import, shown with a planted violation. That keeps one owner per rule.

_Proof:_ plant one violation of each kind and see each fail.

**Built.** `npm run qc:boundaries` runs `scripts/qc/boundaries/check-boundaries.mjs`; `npm run test:boundaries` plants the violations.

- `exceptions.json` lists each excepted import as `importer -> target` without the `src/` or `packages/*/src/` prefix, so a move between roots keeps its entry. Renaming or splitting a file that has one does not: fix the import in that pull request.
- "Only shrinks" means the gate compares the list with the one at `git merge-base HEAD origin/main`. A fixed entry warns; `npm run qc:boundaries -- --write` removes it.
- To mark a package finished, add it to `finished` in `packages.json`.
- It does not check imports that leave `src/` and `packages/`, such as the engine's imports into `scripts/` and `public/data`.

### 5. An engine that runs alone

- Make the five fixes above.
- Move the Battle Value rule files and `capital-bv.json` into `src/utils/construction`, as their own pull request. There are 25 `scripts/validate-bv-*` files. Move 21, and leave `-calculator`, `-cli`, `-mul-overrides` and `-reporting`. The same pull request updates the 58 or so other files that import them, the `../src/` imports inside the moved files, the two output paths in `scripts/equipment-catalog/generate.mjs`, the paths in `ci-changes.test.mjs` and `check-domain-ownership.test.ts`, and `packaging-server-inputs.json` (`node scripts/ci/ci-changes.mjs --write-packaging-server-inputs`). Lint skips `scripts/`, so expect new lint findings.
- Add one command each to test, type-check and run a seeded battle on the freed engine files **where they stand today**, in plain Node with no browser setup.
- Give the battle its units directly, or pass the unit reader in. A lookup by id would otherwise need the app running (see above). `NodeCanonicalUnitService.ts` reads the same files from disk.
- **Tests have no package yet;** `packages.json` maps product files only. The engine command runs only tests whose whole import chain is free, and prints the ones it leaves out. About 370 of the 1,560 tests in engine folders use other packages or shared helpers in `src/__tests__`.

_Proof:_ custom formulas still win; `npm run validate:bv` output is identical; the same seed gives the same events, digests and random-draw count on the old and new commit. One extra planted random draw must fail. The battle runs with the network off.

**This is the first point where the owner has an engine they can run and test by itself.**

### 6. Split the unit job by package

_Implemented 2026-12-23, switched off with the other tests; [`docs/ci/tests.md`](../ci/tests.md) describes it. The text below is the earlier plan._

Four jobs: engine with play, server, and web split in two by test time. First give every test file a package: the last one it imports in the order engine, play, server, web. The `scripts/` and `openspec/` tests that did not move to Static Checks run in the engine job. A test with no job fails the check. _Proof:_ together they run exactly the test cases the old four jobs ran.

### 7. Teach the tools about `packages/`

Many tools only know `src/`, and some would fail silently. Search for `src/` and `@/` in every script, config file and workflow. The main ones: `scripts/ci/ci-changes.mjs`, `scripts/jest/cached-tests.js`, `scripts/hydrate-next-standalone-multiplayer-server.mjs`, `jest.config.js`, `next.config.ts`, `.storybook/main.ts`, `scripts/tsconfig.json`, the Tailwind file list, the determinism audit and this plan's own `survey.mjs`. Also:

| Area                      | Files                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Choosing tests            | `config/playwright/shared-flows.json`, everything in `config/jest/`, `scripts/jest/run-jest-lane.mjs`, `scripts/validate-combat-suite.mjs`, `scripts/qc/validate-combat-simulation-coverage.mjs`, test paths in `pr-checks.yml` and `nightly-validation.yml` |
| Checks                    | `agent-invariant-helpers.mjs`, `check-domain-ownership.ts`, `battle-facade-surface.ts` and `wall-clock-budget-gates.mjs` in `scripts/qc/`; `lint-units.mjs`, `oxlint-units.json`, `.oxlintrc.json`                                                           |
| Generators and converters | `generate-zod-schemas.mjs`, `generate.mjs` and `compare.mjs` in `scripts/equipment-catalog/`, `blk_common.py` and `strict-provenance-inputs.json` in `scripts/megameklab-conversion/`                                                                        |

Fix them together, then move **one** small real folder.

- **Jest only looks in `src`, `scripts` and `openspec`.** A moved test silently stops running until `packages/` is added to `roots`. Compare test names before and after every move.
- **The packaged server loads `src` as source.** `packages/` must be copied into it too, or it fails at start.
- **The models repository compiles against a pinned MekStation commit through `@/`.** Open an issue there before the first move, so it follows the fallback list in this repository's `tsconfig.json`.

_Proof:_ dev server, both Next builders, Storybook, Jest, the packaged server and an Electron build all find the moved folder. If this fails, keep the packages as a map over `src/` and stop here. Everything so far still counts.

### 8. Move the engine, then finish its last imports

- Turn the roughly 1,700 relative imports that cross a package into `@/` first.
- Move one or two folders per pull request. Rename only, no edits. Try each move against three open branches first, and say on every open pull request that touches the folder that it is about to move.
- Clear the remaining wrong-way imports out of the engine. `GameEngine` waits on two: the Toast message and the browser match log in `src/engine/InteractiveSession*.ts`. Pass both in.

_Proof:_ Git reports pure renames; same test names; same digests.

### 9. Play, then server

- Most of play's problem is campaign day processing reading screen stores. Pass the roster and pilots in as arguments, one processor per pull request. **This is the only step with real design risk.** If a processor cannot be separated without changing its results, stop and ask the owner.
- Turn the store types it shares with the server into interfaces.
- Move API route bodies into the server package one family at a time, solo campaign first and multiplayer last.
- Add a small Node host so the server starts without Next. The main blocker is the same unit lookup as in step 5.

_Proof:_ same status, headers, cookies, body and writes per route; the two-player privacy and restart browser tests pass.

## Rules for every step

- A move and a behaviour change are never in the same pull request.
- **Any difference in a replay, digest or golden file stops the work** until it is explained and the owner decides. Do not regenerate one to make a test pass.
- Never regenerate catalogs, fixtures or digests in this work.
- Main stays green. The owner approves each numbered step before its first merge.
- If the exception list has not shrunk for two weeks, stop moving folders. A half-moved codebase with two homes for the same code is the most expensive way this fails.
- If more than one failure a week reaches main from a test moved off pull requests, put that test back.

## When a package may get its own repository

All of these, measured over 60 days:

- at least 80% of the pull requests that touch it touch no other package;
- fewer than two breaking interface changes a month;
- its tests pass from a clean clone with nothing else present;
- something outside this app wants to use it.

## Where the council disagreed

Six Sonnet explorers mapped the code. Opus 5.6 and GPT-6.3 Astra then each wrote a plan and answered the other's.

| Question                        | Outcome                                                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Three packages or four          | Four. Astra withdrew three                                                                                            |
| `packages/` or nested in `src/` | `packages/`. Astra withdrew nested folders after the toy build passed                                                 |
| Small pilot or fix in place     | Fix in place. Astra's pilot was a random number generator and a health check                                          |
| Whole map or only new code      | Whole map, with no exceptions in finished packages                                                                    |
| How hard to cut the CI          | Opus's size of cut. The status fix comes first because Astra showed that Opus's first step would have blocked merging |

**Still disputed:** Opus would delete the guard for a missing `Lint and Test` job; Astra would keep it. This plan keeps a small version. Astra also expects 5 jobs for a web change where Opus expects 9. This plan uses the higher number. Opus also noted that Astra's rule, run everything when unsure, would leave many pull requests at about 14 jobs. Both accept that some failures will show up on main instead of on the pull request.

**Corrected after the debate:** Opus's map had put database migrations and browser storage in `play`. The corrected map has 233 wrong-way imports, not the 204 Opus first counted. The 30% figure at the top used the earlier map.

**Checked afterwards** by a judge who compared this page with the evidence, and by a fresh reader who followed it using only a clone. Their corrections are in.

## Two likely bugs found on the way

Seen by reading the code, not reproduced. Neither is part of the split. Each needs a failing test first.

- `src/components/gameplay/pages/GameSessionPage.states.tsx:59`: the end-of-battle damage calculation subtracts each value from itself, so it always reports none. Another path may still apply the damage.
- `src/lib/multiplayer/server/DurableMatchStore.ts:199`: nothing in `desktop/` sets `MULTIPLAYER_DB_PATH`, so match saves default to a folder inside the installed app, where an update could remove them.

## An older plan, and what this one takes from it

A separation plan from 2026-12-16 sits uncommitted on the owner's PC. It was not part of the council. It reaches the same order: one repository first, folders before packages, and a separate repository only when something else needs the code. Its miniature steps are replaced by the move described above. It also points at memory work that splitting folders will not do:

- `src/utils/construction/equipmentBVCatalogData.ts` loads 38 equipment files at start, whether they are needed or not.
- `src/services/units/CanonicalUnitService.ts` keeps every unit it has loaded and never drops old ones.

Both are worth their own small projects after step 5.

## Not verified

- Nothing in this plan has been compiled, built or run in the real app.
- Job counts and times after the cut are estimates from past runs.
- Test counts that say "needs no browser" come from reading code, not from running it.
- Nobody has checked which old scripts people still run by hand.
