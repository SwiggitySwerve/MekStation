# CI gardening rules and integration

**Since 2026-12-22 the Guard uploads no observation and no workflow checks budget
raises.** The weekly run therefore finds no new evidence and is expected to fail
until step 3 of `openspec/council-decisions/2026-12-22-repository-split.md`
removes it. The Guard-producer and budget-raise rules below describe code that
stays until then.

G3's `scripts/ci/garden-*` modules own weekly evidence selection, issue/ratchet
publication and budget-raise approval. G1 owns all workflow wiring, budget
definitions, metric projections and budget serialization. G2 owns observation
validation, run normalization, comparison populations and median arithmetic.

## Weekly invocation

Run weekly on a UTC schedule and through manual dispatch, from the default
branch only. G1 supplies the combined public APIs to `prepareGarden`:

```js
const api = {
  ...budgetConfig, // budgetDescriptors, budgetTargetGaps, ratchetBudgets, serializeBudgets
  ...budgetMetrics, // validateRepositoryMetrics, observedBudgetValues, packageContributors
  ...budgetWorkflow, // workflowGraphFromSource
  ...ciMetrics, // median, selectMainObservations
  ...ciReportGithub, // collectRun
  ...ciObservation, // validateObservation
  ...ciTestMetrics, // compareTestFiles
};
const prepared = await prepareGarden({
  github,
  owner,
  repo,
  now: new Date().toISOString(),
  config,
  budgetConfigHash,
  expectedBaseSha,
  api,
  projectEvidence: (envelope, budgets) =>
    projectGardenEvidence(envelope, budgets, api),
});
```

`config`, its exact-byte digest and `expectedBaseSha` must describe the same
trusted main checkout. Each canonical observation describes a PR Checks main
push. Its filename and `observation.identity` identify that completed source
run; `artifact.workflow_run` identifies the run that actually uploaded it.
For each source head the collector fetches the immutable PR Checks YAML,
calls G1's `workflowGraphFromSource(text)`, then G2's `collectRun` with fresh
attempt/jobs API data. The artifact observation must equal that normalization,
including `identity.completedAt`, timing values and comparison key. A historical
baseline cannot reuse another head's graph. Archives contain exactly one bounded JSON member; extraction
and PR code execution are unnecessary. Raw failed/cancelled observations remain
available to G2's comparator, which excludes them from the successful baseline.
`packages` and `budgetConfigHash` default to null in G2's envelope.
G2 also owns the nullable `producer` stamp and its validator. An unstamped
legacy/direct-source artifact is accepted only when the actual artifact metadata,
owning repository IDs, source run/attempt/head and artifact creation time match
the verified source attempt. A stamp cannot substitute for those API facts.

A final observation uploaded by the Guard has a distinct producer run. Its G2
stamp must bind that actual run/attempt/head to the unchanged source tuple.
The live producer must be a completed successful `workflow_run` of
`.github/workflows/lint-and-test-guard.yml`, in the owning repository on its
default branch. The collector pins the live default commit and checks that the
producer commit is its ancestor; a branch string alone never grants trust.
G1 parses the Guard YAML at that producer SHA, and G2 normalizes fresh producer
attempt/jobs. Artifact creation must fall inside that actual attempt (job
completion is compared at GitHub's second precision). Producer/source identities
remain separate in the retained manifest. Wrong or unavailable evidence rejects
the artifact; all main-push, source-head graph and fresh source normalization
checks remain mandatory. No PR or producer code is executed.

G1 validates repository/package evidence and recomputes observed budget values;
configured caps never substitute for observations.
G1's `budgetTargetGaps(config, observedMedians)` supplies policy targets and
observed gaps. The issue displays enforced caps and configured gaps separately
from observed medians/gaps. Null observations stay unknown. Bootstrap baselines
are defined by G1; G3 does not classify that initialization as a cap increase.
Ratchets use descriptor values for enforced caps, rather than tracked targets.

Use separate permission scopes: collection needs `contents: read` and
`actions: read`; `updateGardenIssue` needs `issues: write` and `contents: read`;
`proposeRatchet` needs `contents: write` and `pull-requests: write`. All adapters
default to `dryRun: true`. Pass `dryRun: false` explicitly to publish. Serialize
weekly publications with one repository concurrency group. Never execute PR
scripts, install PR dependencies, or execute downloaded artifacts with a write
token. Preserve the prepared report and its source manifest as run evidence.

`updateGardenIssue({github,owner,repo,body:prepared.body,dryRun})` reuses one
marker-identified issue authored by the live repository owner or GitHub Actions
bot, reopening it if necessary. Multiple authoritative copies fail visibly.

Call `proposeRatchet` only when `prepared.ratchetContent !== null`, with
`budgetPath: 'config/ci/budgets.json'`, `expectedBaseSha`, the prepared content
and `prepared.ratchetBody`. It creates one draft PR from current main through
the Git data API. It preserves existing proposals/branches, never force-pushes,
and refuses to write after main moves. A failed PR creation leaves a branch for
explicit recovery; reruns report that branch instead of overwriting it. Root
alone merges. Link each created PR in the orchestration thread.

## Weekly evidence and ratchets

The report covers the seven full UTC days ending before today and compares
them with the preceding seven days. G2's `selectMainObservations` selects complete, successful, comparable
main observations; runner/DAG changes never pool into a common baseline. Only
the latest attempt of each run counts. Test timings use actual execution data,
with unknown baselines and incomplete censuses preserved. PR associations are
reported as associations; they do not prove causality. Cache rates divide
observed hits by observed attempts and include coverage. Package members use
G1's complete census and G2's median.

A lower limit requires three distinct complete runs on every one of the seven
days, the same current budget digest, and more than 15% headroom on each daily
median. The proposed integer cap is the ceiling of the largest observed value
divided by 0.85, so it retains 15% headroom over every included observation.
No change is proposed when rounding leaves no safe lowering. Any malformed or
unreadable source blocks proposals. Missing complete budget projection, days,
or observations cannot authorize a change. G1 descriptors disable timeout
ratchets until comparable measured replacement samples are available.

## Budget raises

Count budgets are report-only (PARITY-PLAN §193.2): `limits.*` and `targets.*`
(typical PR jobs, unkeyable tests, repo-wide keys), `dependencies.*` and the
`reporting.*` job-time caps. A raise that touches only those keys passes as
`count-report-only` with each key's delta in the message, and needs no label,
review or record. Any other key in the delta, such as a timeout or a dropped
typical profile, or an ID G1 does not define, keeps the rules below; in a mixed
delta only those keys need approval, and the count deltas are still reported.

G1's `budgetRaises(base,head)` alone validates/detects budget relaxations,
including removed limits/profile bypasses. `checkBudgetRaise` reads both exact
PR blobs as JSON and calls that API. A non-count raise requires the
`ci-budget-raise` label and the latest live human repository owner's explicit
`APPROVED` review on
the exact current PR head. The owner comes from GitHub's repository API, not
an allowlist. A self-authored PR, bot/nonowner review, stale head, later owner
comment/change request/dismissal, malformed delta or missing metadata fails.
The approval and review contexts must be reread when labels/head/base/reviews
change. G1's trusted workflow must rerun those events and make the approval
status required through repository policy; these modules alone do not install
workflow or branch-protection enforcement.

Every PR here is authored under the owner's account, and the owner cannot
review their own PR, so the review path can never pass for them. An
owner-authored raise instead passes on a committed owner ruling
(PARITY-PLAN §186.2): `config/ci/approved-budget-raises.json`, schema
`mekstation/ci-budget-raise-approvals/v1`, holds
`approvals: [{ pr, key, from, to, ruling: { section, quote } }]`. `key` is the
G1 raise id (for example `timeouts.e2e.minutes`); `section` matches
`PARITY-PLAN §N`, `PARITY-PLAN §N.M`, or a program decision ID `D-<slug>`;
`quote` is the owner's words, non-empty. Every
non-count raise in the PR's delta needs this PR's entry with the same key and the same `from`
and `to`, and the `ci-budget-raise` label is still required. A missing entry
(`missing-approval-record`), a different value (`approval-record-mismatch`) or
a malformed record (`invalid-approval-record`) fails; with no record at all the
refusal stays `self-approval`. All matched passes as `owner-ruling-record`.

The record never approves itself: `checkBudgetRaise` reads it at the PR's base
commit (`pr.base.sha`), never its head, so an entry a PR adds for itself is
invisible to that PR. The base commit is main's tip as of the PR's last head
push or retarget, not the live tip of main. So once an entry PR has merged, the
raise PR must merge main and push before its approval check can pass. Likewise,
removing an entry from main stops it approving an open PR only after that PR's
next push.

An entry reaches main only through its own separate, reviewed PR, and that PR
must cite an owner ruling (a parity-plan section or program decision ID and
quote); an entry without one is not added. The code checks only the citation's
form (`PARITY-PLAN §N`, `§N.M`, or `D-<slug>`, and a non-blank quote); the
external plan and decision ledger are not in this repo. The reviewer of an entry
PR must therefore check the cited ruling and quote against the owner record. The
same actor must never both author and merge an entry and its raise without that
review.

A brand-new budget key (`before: null`, positive finite `after`, such as a new
job's `timeouts.<id>.minutes`) may use the record with `from: null` and a
positive numeric `to`. Strict equality on `from` keeps `from: null` from ever
approving a real raise on an existing key, and numeric `from` from matching a
new key. The record still cannot approve a raise whose `after` value is `null`:
a removed key or a dropped typical profile. Entries require a finite numeric
`to`, so these always refuse as `invalid-approval-record` or
`approval-record-mismatch` (or `missing-approval-record`). They need the
non-record path: the label and the owner's exact-head `APPROVED` review. A
non-owner author always uses that path; the record plays no part there.

The adapter writes `CI Budget Raise Approval` only to the head it evaluated,
which `checkBudgetPolicy` binds to the head its run is for (it never writes to
a newer head). Only trusted
base/default code may hold `statuses: write`. Review signals can be read-only;
a trusted verifier independently reads live PRs/reviews, without consuming
untrusted code or artifacts. Count every automatically induced job, including
post-run verifiers, in the typical-PR census. Any separate budget-change
profile must be explicitly declared by G1.

## Focused proof

```sh
node --test scripts/ci/garden-*.test.mjs
```

These Node tests cover G3's policies/adapters with G1/G2 ports as boundaries.
The ZIP boundary also runs Python without extracting paths. They do not claim
that historical real seven-day observations exist, that workflows are wired,
or that branch protection requires the status. G1/G2 integration and CI at the
published PR head are separate required evidence before enabling automation.
