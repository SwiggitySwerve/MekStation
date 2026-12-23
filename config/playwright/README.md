# PR E2E duration allocation

`scripts/playwright/ci-e2e-plan.mjs` owns the fixed PR specs and their worker,
retry and trace policies. The workflow continues to name those specs explicitly;
the runner rejects an invocation that changes any of those policies.

Every invocation collects the live Chromium census. First-attempt passing
durations in `ci-durations.json` are scheduling weights, never cached test
results. A new test without a weight still runs and gets the largest recorded
weight; a test the census lists as skipped (`test.skip`/`test.fixme`) never
runs, so when it has no recorded weight it weighs nothing instead (a skipped
test that still has a recorded weight keeps it until the weights are
refreshed). A `test.fail()` test's first-attempt expected failure
is recorded like a pass. Missing specs, duplicates, collection errors or
invalid weights fail.

The planner assigns the longest groups first to the PR shard that would end
first (`--shard=<i>/<n>`, n from 2 to 8), across suite boundaries.
PR Checks uses eight shards on ready PRs, pushes to main, scheduled runs and
manual dispatches. Drafts hold the entire matrix. Gates and library-smoke
split by test, with one worker for gates and four for library-smoke. Data
and shared-flow specs stay together by file on one worker, except a file listed
in the suite's `splitFiles`. They run beside library-smoke on their own server, so
the planner counts only the longer of the two.

Before execution, the runner verifies its generated native `--test-list` against
Playwright's actual selection. After execution it verifies the JSON report
against the same plan. The original gate retries remain zero with retained
failure traces; the library-smoke suite (the customizer library and the
tactical-map smoke in one 4-worker run) retains its configured retries. The
gate suite runs before it, and the data suite beside it.

CI uploads each shard's plan and JSON reports for three days. Refresh weights
from downloaded reports, then review and format the generated JSON:

```sh
node scripts/playwright/record-ci-e2e-durations.mjs RUN_ID path/to/gates.json path/to/library-smoke.json > config/playwright/ci-durations.json
```

Include all suite reports from every shard; multiple runs use comma-separated
run ids and median observations. `--plan-only` appended to a workflow invocation
checks its complete native selection without starting a server or browser.

The wrapper overrides step-level `PLAYWRIGHT_HTML_OUTPUT_DIR` and
`PLAYWRIGHT_JSON_OUTPUT_FILE`: each suite owns `playwright-report-SUITE` and
`e2e-timings/SUITE.json`. The failure upload includes the library-smoke HTML folder.
`e2e-timings/listing-SUITE.json` records each census/selection collection and its
total wall time, so after-run samples count the listing overhead (up to six
collections per shard) as well as browser/server time and job setup.

After the suites, each E2E shard runs `report-retry-passes.mjs` on its
`e2e-timings/SUITE.json` reports. Every test that passed only on retry
(Playwright status `flaky`) becomes a `::warning` annotation titled
`E2E retry-pass (SUITE)` at its spec and test line, and a row in the job
summary (suite, spec:line, test, attempts, first failure line). A shard with
none adds one `No E2E retry-passes` line. A report the shard did not write is
skipped, an unreadable one is a notice, and the step never fails the job.

## Nightly suite set

`ci-e2e-plan.mjs` also owns the Nightly suite (`nightlySuites`): one single-worker
suite over every spec file in the Chromium census with `@E2E-19|@E2E-25`
excluded. `node scripts/playwright/run-ci-e2e.mjs --suite-set nightly --shard=I/N`
(N is required) plans that census with the same planner, using
`nightly-durations.json`, then runs shard I. Each shard re-derives the plan and
fails if the N shard plans do not partition the census, if its own shard plans
zero tests, or if it executes zero tests or a different set than planned.
Only the recorder writes the weights, from Nightly JSON reports of all shards:

```sh
node scripts/playwright/record-ci-e2e-durations.mjs --suite-set nightly RUN_ID path/to/shard1.json path/to/shard2.json path/to/shard3.json > config/playwright/nightly-durations.json
```

Nightly Validation runs three shards (`Full E2E Shard (chromium, I/3)`), each
uploading `nightly-e2e-timings-I` (its plan and `nightly.json`, the reports to
reseed from). The `Full E2E Suite (chromium)` job then runs
`summarize-nightly-shards.mjs`: it fails unless every shard succeeded and the
shards' executed tests equal a fresh census of the same head exactly, and it
prints merged first-attempt and retry-only lists.

The first seed comes from one unsharded run (44284322346, converted from its
HTML report). After the first green sharded Nightly, reseed from the three
`nightly-e2e-timings-I/nightly.json` reports, adding green runs as they come.
The current seed (2026-12-11) is the per-test median of four sharded runs:
three green, plus red 48676409396, whose one failing test contributes no
duration because the recorder keeps first-attempt passes only. The three
`awards.spec.ts` "Awards From the Pilot Vault" keys were spliced in alone from
48765965896's reports; every other weight is unchanged.

A test with no weight still runs. The runner prints one `Unknown E2E weights`
`::warning` naming each one (the first 20 and a count past that), and the plan
lists them in `unknownKeys`. It never fails the run.

## Shared-flow map schema

`shared-flows.json` records the C3/C4-reviewed flow inventory, and Detect
Changes selects PR browser specs from it (`flowSpecsForChanges` in
`scripts/playwright/shared-flows.mjs`):

- A changed file hits a `pr`-tier flow when it matches one of the flow's
  `paths`; the flow's `specs` join the data suite, which runs them on one worker,
  whole files, spread over the E2E shards by `ci-durations.json`
  `fileMilliseconds`. Unit tests (`__tests__/`, `*.test.*`), stories and
  Markdown never hit a flow. An edited `pr`-tier spec selects itself.
- `nightly`-tier flows, the by-design list and env-gated tooling never run on
  PRs. Their paths name the changes that run a branch Nightly dispatch before
  merge: `multiplayer-session` (the full set; `multiplayer-session-pr` is the
  five-spec PR subset) and `campaign-persistence-sweep` (968 s, more than a PR
  task's 10 minutes). Detect Changes shows each nightly-tier hit as a `Branch Nightly required`
  warning annotation (`nightly flow <id> hit by <file>`). The literal unit-data
  trigger (`unit-spec-refs.mjs`) follows the same rule: it drops env-gated
  tooling, and lists nightly-only specs that name a changed unit in one such
  warning instead of running them.
- PR listings and runs leave out `@E2E-19|@E2E-25` as Nightly does: those
  privacy-pack rows need the combat-journal arm only Nightly's armed step sets.
- A PR that changes this file runs every `pr`-tier flow whose `tier`, `paths`
  or `specs` differ between the base and head maps, with both versions' specs; a spec it takes
  off PR selection altogether is printed in the Detect Changes log, not run.
- Every PR-selectable spec outside the fixed suites needs a `fileMilliseconds`
  weight under the PR task timeout (`shared-flows.test.mjs`).

All mapped specs remain part of nightly coverage.

The top-level object has two arrays: `flows` and `nightly-only-by-design`.

| Flow field     | Contract                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Unique, non-empty flow identifier.                                                                                                                                                                 |
| `owner`        | One of `C1`, `C2`, `C3`, `C4`; joint responsibility goes in `notes`.                                                                                                                               |
| `paths`        | Non-empty array of repository-relative picomatch globs, including shared components. Each must match a file from `git ls-files`; dotfiles are included.                                            |
| `specs`        | Exact `e2e/**/*.spec.ts` paths; files must exist. A spec may serve multiple flows.                                                                                                                 |
| `pendingSpecs` | Optional array of `{ spec, owner, reason }` for named specs not written yet. Owner is C1-C4 and reason is non-empty. Each path must be absent; when it lands, move it into `specs` in the same PR. |
| `tier`         | `pr`: selected on PRs that change `paths`. `nightly`: never selected on PRs.                                                                                                                       |
| `notes`        | Non-empty rationale, review decisions and exceptions.                                                                                                                                              |

A flow may have empty `specs` only while it has at least one `pendingSpecs`
entry. `campaign-persistence` keeps the PR-sized pending-write adoption spec;
the unload sweep is the nightly-tier `campaign-persistence-sweep` on the same
save and service-worker paths.

Each by-design entry is `{ spec, reason }`, with an existing exact spec path
and a non-empty reason. This list accounts for every spec outside the shared
flows. Its historical name does not remove existing fixed PR coverage: entries
already in PR gates/smoke say so explicitly. A spec cannot be both mapped and
by-design. `customizer-layout-workbench` stays here per C3's review.

Two env-gated tooling specs are excluded explicitly by the guard:
`e2e/flow-audits.spec.ts` (`MEKSTATION_FLOW_ID`) and
`e2e/scenario-pack-minting.spec.ts` (`MEKSTATION_MINT_PACK_ID`). They require
explicit tooling invocations and are outside default nightly/PR selection.

`scripts/playwright/shared-flows.mjs` owns the guard and the selection. The
guard's tests live in `ci-e2e-plan.test.mjs` and the selection's in
`shared-flows.test.mjs`; the "E2E shard planning and coverage guards" static
check runs both. The guard also proves the selector's matcher
(`path.posix.matchesGlob`, as Detect Changes has no node_modules) matches the
same tracked files as picomatch for every glob. The guard reads tracked paths and discovers spec
files directly, including untracked specs, without a browser or census:

```sh
node --test scripts/playwright/*.test.mjs
```

The C3 fail-open rule for shared customizer, stores and unit services is the
`unit-save-load`, `unit-open` and `editor-commit` globs: a change under
`src/components/customizer/**`, `src/stores/unit*` or `src/services/units/**`
selects all three.
