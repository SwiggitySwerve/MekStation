# Deterministic CI budgets

**Since 2026-12-22 no workflow asks for or publishes budget approval.** `Lint and
Test` is decided only by its own job, which has another name on a draft. The four
`ci-budget-*` approval workflows and the aggregator's approval step are gone, and
the Guard only reports a missing `Lint and Test` job. Raising a budget needs a
normal reviewed pull request. `budget-approval.mjs`, `budget-reconcile*.mjs` and
`garden-approval*.mjs` stay until step 3 of
`docs/repository-split/2026-12-22-repository-split.md`, because pull requests
whose merge ref is older still load the approval script from main. "Approval code
kept for older runs" below describes that code, not a live gate.

Count gates are report-only (PARITY-PLAN §193.2). `budget-check.mjs` still
computes every count on every run and prints typical PR jobs and the Jest cache
census (`Cache: … files, N unkeyable, M repo-wide`); the root/desktop dependency
counts are printed only when over, and every count is in the
`ci-budget-repository` artifact. A count over its configured value prints
`<key> over budget (report-only, +delta): …` and a `::warning` annotation on
GitHub Actions, keeps the PR and changed-test attribution, and the run passes.
The values are kept in the `overBudget` list of the `ci-budget-repository`
census artifact. What still fails the step: a workflow timeout that differs
from its budget, an invalid or malformed `budgets.json`, a byte limit in the
tree, a missing/unknown census, an unsupported workflow shape, a
representative profile missing or reclassified, a manifest/lockfile disagreement and malformed PR labels.

A job's `timeout-minutes` is `ceil(2 * median / 60)` of its recorded samples, and
at least its minimum in `budget-config.mjs` (`timeoutMinutes`). The five test
jobs have a minimum of 20 on every event, and carry the samples of the unit shards
they replaced until they have run: a pull request usually skips tests whose
saved result still holds, so the median is far below a run that finds none, and
that run must finish instead of being cut off.

`budget-config.mjs` owns the schema, canonical numeric IDs, units, deltas and
lowering API. `config/ci/budgets.json` declares non-size limits. Package size
and memory growth are advisory observations, never acceptance or approval gates.
The byte fields `standaloneStaticBytes`, `webZipBytes` and `installerBytes` are
absent from `limits`, descriptors, raise detection and automatic ratchets.
Legacy byte-limit fields are accepted on either base or head, in any subset,
with their values ignored (PARITY-PLAN §24). They never enter canonical budget
values, comparisons, approval raises or ratchets. `budget-check.mjs` uses
`loadBudgetTree` in the required PR Checks static-checks job to reject every
`limits.*Bytes` field in the merge tree. Old untouched branches inherit main's
config, while a reintroduced byte cap fails. Decimal MB means
1,000,000 bytes. Unknown/missing inputs fail; counts never substitute for missing
observations. `budget-metrics.mjs` owns collection and observed projections;
G2's `ci-metrics.mjs` owns timing statistics, run normalization and reporting.

Optional `reporting:{jobMinutes,criticalPathMs}` supplies two finite positive
fractional aggregate display caps. Absence stays valid for older configs;
present objects require exactly both fields. Canonical IDs are
`reporting.jobMinutes` (minutes) and `reporting.criticalPathMs` (ms).
`reportingLimits` and `projectTimingLimits` expose configured values only.
First additions constrain previously unconstrained metrics and are initial
baselines, scoped solely to these IDs. Increases/removals are report-only
counts (PARITY-PLAN §193.2); other simultaneous relaxations still count.
Manual lowering may preserve positive fractions; automatic timing ratchets stay
disabled until a canonical complete comparable timing projection exists.
These display caps do not change runtime assertions, hard budgets or label
criteria. G2's report labels use actual per-job breaches or aggregate values
strictly over main p75 by 20% with at least five comparable main samples,
never test-file growth or display-cap crossings. Below five, aggregates are
informational with their sample count; missing data remains unavailable.
The minimum does not apply to per-job budget breaches. Report comments retain
the selector's exclusion reasons with run/attempt/head for each excluded sample.

Deploy compatible trusted schema support before adding populated config fields.
The first stage leaves the config unchanged. Only after a main push runs the
new Guard may the second stage initialize exact measured main R7 p75 times1.15;
retain raw cohort/run/head/attempt evidence and never reset a later cap upward.

The first count baseline is 10 induced jobs, 57 unkeyable files and
93 repo-wide keys. Root authorized this bootstrap before any cap existed on
main. The repo-wide limit is now 94: the owner raised it by one for
`packages/engine/src/services/construction/__tests__/editableMechProjection.callers.test.ts`
(PARITY-PLAN §185). `targets` retains 9/55/80 as tracked goals, displayed through
`budgetTargetGaps`; missing observations remain unknown. Since PARITY-PLAN
§193.2 these counts and their targets are report-only.
Automated ratchets only lower.
The extra trusted Guard entered main in #2666 (597976eb3); including it corrects
9-to-10 job accounting. The 55-to-57 and 80-to-93 gaps use the full actual-keyer
census; no individual introducing merge has been established by cheap history.

Typical PR counts include detector, every matrix leg that runs, aggregator,
reporting and automatically induced trusted workflow jobs. Gated jobs remain
visible in the expanded census. Desktop/global-CI/budget-change profiles are
explicitly exceptional. Unknown secondary job conditions count as active.
`workflow_run` cycles and unsupported matrices/conditions fail closed. The
post-run guard has a separate trust boundary and counts toward the reported ten.
The primary fan-out must exactly match the aggregator's `needs`; its runtime
boundary rejects empty/missing results and every unproved skip.

The typical PR lifecycle includes `opened`, `synchronize`, `reopened` and
`ready_for_review`. PR triggers with omitted `types`, or any of those types,
count when their paths match. Label-only and other event workflows stay visible
by name and event types in each profile's `otherEvents` census and budget report;
they do not consume the typical PR job cap. Induced `workflow_run` jobs still
count whenever their source workflow counts.

Cache counts come from native Jest selection (unit/corpus with the production
split/performance flags) and `scripts/jest/cached-tests.js`'s actual keyer.
Full sorted selected/unkeyable/repo-wide file lists accompany every count.
Neither count changes keyer semantics, test selection or coverage.

Root and desktop lockfile v3 entries exclude the root package entry. Direct
dependencies are unique names across dependencies, devDependencies,
optionalDependencies and peerDependencies. Manifest/lock disagreement fails.
Growth over the configured baseline is report-only (PARITY-PLAN §193.2), and
so is raising the baseline. `budget-dependencies.mjs` owns this count. The
trusted live approval policy still reads both manifests and lockfiles at the
PR head and fails closed (`invalid-dependencies`) when they disagree.

Timeouts are static configured minutes, ceil(twice the recorded median seconds
divided by 60), minimum one minute. Config retains actual GitHub run/job samples
and the measured median. No new elapsed-time assertion runs in tests. These are
initial hosted samples: three complete successful main runs for the ordinary
jobs and prior PR samples for Windows/macOS packaging. The schema recomputes
the declared median from these samples. Fresh execution may expose a need for
new evidence and an owner-approved change, never an automatic increase.

The complete web artifact has exactly four unfiltered input roots:
`.next/standalone`, `.next/static`, `desktop/dist`, `public/record-sheets`.
Hidden Next output is required; every source public file must appear with
identical bytes inside standalone. Both static copies count. The ZIP uses those
same complete files and verifies every archived path/hash. In-root symlinks are
stored as links without following their referents; their encoded target-path
bytes count as the link's own bytes, and their count/paths are reported separately.
Escaping links fail. Standalone+static
counts file bytes under the first two roots; ZIP counts its actual byte length.
Link targets resolve from each link's own parent. Escape errors include the raw
target, resolved target and artifact root. An internal missing target is reported
as `dangling-in-root`, with a separate count/path census; it is not an escape.
Successful web/installer censuses report zero escaping links only after every
link passes that boundary. A real escaping build-machine path remains a failure.
The release installer census measures every installer in the existing validated
release-upload inventory and reports its maximum, without a byte ceiling. No subset,
exclusion or omission flag is accepted. The existing PR Linux pack job now
produces its complete tar.gz installer as well as the unpacked application;
the exact installer bytes and SHA-256 are recorded. Other platform installers
remain measured by the release gate when produced. No catalog/public byte is
excluded from the web ZIP or Linux application. Valid measurements never fail
because of their magnitude. Missing roots, invalid inventories, escaped links
and public-byte/hash mismatches remain integrity failures.

The PR report shows all three package measurements, comparable main medians,
signed deltas and baseline run/attempt/head identities. Missing or invalid
telemetry is unavailable, never zero. Package rows do not affect report status,
review labels, budget approval or count ratchets. Historical package artifacts
remain readable. Weekly reports retain per-path byte contributors.

The screenshot evidence-quality minimum, defensive bounds on untrusted input,
GitHub summary clipping, CAMP observation protocol bound and Next build heap
allocation remain. Container health behavior and runtime performance proofs
are handled separately from this CI budget policy.

Generated budget reports and the measured web ZIP live under `RUNNER_TEMP`,
outside the checkout, so formatting, lint and source-cache keys cannot consume
them. The shared default-output boundary rejects a workspace-local temp root;
workflow contracts pin report arguments and artifact uploads to runner temp.

G3 owns weekly policy code; G1 owns all workflow wiring. Read-only jobs
prepare source-head graph JSON and timing/census artifacts. Since 2026-12-22 no
workflow publishes the final canonical observation, so the weekly `CI Garden` run
finds no new evidence and is expected to fail until step 3 removes it.
G2 owns canonical producer validation; G3 verifies live artifact/producer/source
provenance before a weekly observation can qualify. Weekly collection has read
permissions; a separate trusted job publishes the issue or a proven lowering.

## Approval code kept for older runs

Everything from here on describes retired behaviour; the present tense is that
of the code while it was wired.

The primary aggregator enforced live budget approval read-only.
It imported the current `main` validator from a separate
non-cone sparse checkout on every run, including job re-runs, and logged
`budget-validator: main@<commit SHA>`. Pull requests whose merge ref predates the
removal still do. Its sparse set contains `scripts/ci` and
only `scripts/lib/statistics.mjs` outside that directory, required transitively
by `budget-config.mjs`. A static import-closure test guards that set. It omits
`config/ci`: `checkBudgetPolicy` reads the PR's budgets through the GitHub API
at live head/base SHAs, independently of the validator's code revision.

Every evaluation is bound to the head its run is for. Callers pass
`expectedHead`: the aggregator passes its `pull_request` head, the guard its
source run's head, and the approval workflow its event's head (or the live head
read once at dispatch). A caller that passes none, such as a run whose merge ref
predates the binding, is bound to the head of its own `pull_request` event. A
run with neither is refused as `unbound-run` and should merge `origin/main`. A
run bound to a superseded head writes nothing; the new head is evaluated by its
own run. Statuses go only to the evaluated head.

A refusal fails the publishing job unless the run proves a superseded head.
Every PR read the evaluation makes, outer and nested, is logged in order, and
`supersededHeadProof` exempts the job only when all of these hold: every read
kept the first read's base and labels; every read during the evaluation, and
every nested result, was about the run's head; no nested check refused a
changed context; and a read after the evaluation shows a new head. Anything
else fails the job, including a head change first seen during the evaluation.

Trusted events publish `CI Budget Raise Approval` and a policy status under the existing
`Lint and Test` required name. Approval first holds that status pending and
upgrades it only after the actual latest GitHub Actions aggregator check passed.
Missing/running checks cannot become green through approval alone. A run that
skipped E2E (a draft PR's run, whose `ready` gate is false) stays pending.
A successful run must list each E2E shard from 1 through the denominator
in its job names exactly once, completed and successful. This lets a complete
older matrix count while a partial or mixed matrix stays pending. Label/review
revocation fails the existing required context without needing a new required
context setting. Default-branch trusted publishing begins after bootstrap lands;
the bootstrap PR itself runs the required primary policy check read-only.

Event-driven budget publishers have no job or workflow concurrency queue.
GitHub replaces older pending work within a group, so no branch/repository/SHA
key can ensure every PR's label revocation is evaluated. The Guard retains its
existing workflow-level `ci-report-<repository>-<branch>` group for report
ordering, and hourly reconciliation is serialized in its own group (below). Label
evaluations run independently of that report group, and every actual budget
success from the Guard uses the same verification below.

Commit statuses are SHA-scoped. Before each success, the publisher lists open
PRs associated with the evaluated SHA into `main` in this base repository and
requires every open exact-head PR to pass the same read-only budget policy.
PRs into other branches do not participate, matching the label workflow and
branch-protection scope. A refusal, an
unbound/superseded peer or an unavailable association/PR read refuses success.
Nested approval statuses use a no-op sink and never publish real statuses.

The same base-branch/repository predicate applies to the triggering PR in
`checkBudgetPolicy`. An out-of-scope target returns `not-main` after the initial
eligibility read, evaluates no rules and writes no statuses. It is a successful
no-op for both publishers and read-only aggregators, with a plain skip log line.
An associated PR retargeted out of scope between listing and its live read is
skipped by that same decision.

The unfiltered `CI Budget Label and Base Approval` workflow handles `labeled`,
`unlabeled` and `edited` into main. Its job condition permits edited events only
when `changes.base` exists, so title/body-only edits allocate no runner. Retargets
into main therefore evaluate even with no budget-file diff. Edited events are
not typical lifecycle events in the census; this workflow stays in `otherEvents`
with its name and all three event types, without adding counted jobs.

After every actual success write (approval or final `Lint and Test`), the
publisher re-reads through its recording client and checks the triggering PR's
head/base/labels, then re-lists and re-evaluates all open exact-head associated
PRs into `main`, including fresh owner reviews. Any refusal or changed triggering snapshot corrects that context to failure
on the same evaluated SHA. A head change found after success fails the job,
without the pure superseded-head exemption. The log identifies each PR so
different PRs' legitimate base/label snapshots do not corrupt that proof.

For a last success at w followed by verify at r>w, a revocation visible before r
is corrected. A revocation after r triggers an independent evaluation that writes
after w. A stale success written after another run's failure is corrected by its
own verify, including when the revocation belongs to another PR sharing the SHA.
This argument assumes every listed association and PR read reflects relevant
changes made before it. Reads of PR state (labels, reviews, association) are not
linearizable; no specific lag is verified either way. A lagging association list
or stale PR/review read can miss a revocation until a later evaluation.

The protocol is not atomic. A publisher killed after writing success and before
verifying leaves that success in place until another completed evaluation of
the same head. The next completed same-head evaluation closes it: label events (unfiltered), PR Checks
completion/Guard, relevant approval PR events, review signals, or owner dispatch.
A return to a formerly green SHA also needs its own evaluation. There is no
bounded closure if no further evaluation completes or the API remains stale.
Manual dispatch uses the same write/verify protocol and has no separate queue.

`CI Budget Reconciliation` runs hourly at minute 17 and supports manual dispatch
only from the default branch. It checks out only that trusted branch, installs
nothing and never executes PR code. It paginates open PRs into `main`, skips
drafts, then reads each PR's live eligibility and head before binding
`checkBudgetPolicy` to that head. The shared policy, SHA-wide approval and
write-then-verify path decide every status; the schedule grants no approvals.
Its opt-in publication mode omits the provisional `Lint and Test` pending hold;
event-driven callers retain their existing behavior. Before each publication,
the reconciliation client reads the latest combined status for that context.
An unchanged state is logged as `confirmed, no write`. Failure withdraws a
green, and success only clears an existing failure/error. Reconciliation
deliberately leaves a missing status alone when the policy passes; pending
statuses also await an event-driven publisher. A policy pass with primary
checks still pending or in progress writes nothing to the aggregator and is
summarized as `skipped: checks in progress`. Every success actually written is
followed by the existing live verification and same-head correction path.
This avoids spending GitHub's 1,000 statuses per SHA/context on hourly green
confirmations. It cannot repair a context whose status quota is already full;
event-driven publishers still consume that quota.
Policy refusals withdraw success on the evaluated head and log the PR number,
head and reason through the shared `policyOutcomeLine`. They are correct
findings, not scheduled-job failures. Reconciliation never adds or removes a
label: labels are only read, and every success it writes is the policy's own
verdict on the evaluated head with the approval label read at evaluation time.

<!-- reconciliation-transitions:start -->

### Reconciliation status transitions

The live policy supplies the desired state before the current-state table is
applied. The two contexts have different meanings:

| Context                       | Policy and primary-check result                                                         | Desired state                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `CI Budget Raise Approval`    | Policy passes on the bound head                                                         | Success                                                          |
| `CI Budget Raise Approval`    | Policy refuses                                                                          | Failure                                                          |
| `Lint and Test` policy status | Policy refuses, regardless of primary progress                                          | Failure                                                          |
| `Lint and Test` policy status | Policy passes; head-bound primary run and fresh aggregator check completed successfully | Success                                                          |
| `Lint and Test` policy status | Policy passes; head-bound primary run completed unsuccessfully                          | Failure                                                          |
| `Lint and Test` policy status | Policy passes; primary pending/in progress, or no proven completed verdict yet          | No write; `skipped: checks in progress`                          |
| Either                        | Head/base/labels change during evaluation or verification                               | Failure requested on the evaluated head only; never the new head |
| Either                        | Ineligible, unbound, or superseded before evaluation starts                             | No evaluation or write                                           |

| Context                       | Current state | Wanted failure | Wanted success                                     |
| ----------------------------- | ------------- | -------------- | -------------------------------------------------- |
| `CI Budget Raise Approval`    | Missing       | Write failure  | No write                                           |
| `CI Budget Raise Approval`    | Pending       | Write failure  | No write                                           |
| `CI Budget Raise Approval`    | Failure       | No write       | Write success, subject to reserve and verification |
| `CI Budget Raise Approval`    | Error         | Write failure  | Write success, subject to reserve and verification |
| `CI Budget Raise Approval`    | Success       | Write failure  | No write                                           |
| `Lint and Test` policy status | Missing       | Write failure  | No write                                           |
| `Lint and Test` policy status | Pending       | Write failure  | No write                                           |
| `Lint and Test` policy status | Failure       | No write       | Write success, subject to reserve and verification |
| `Lint and Test` policy status | Error         | Write failure  | Write success, subject to reserve and verification |
| `Lint and Test` policy status | Success       | Write failure  | No write                                           |

A no-verdict result leaves every current aggregator state unchanged. Approval
still follows its independent budget-policy verdict. Equal states never write.
Leaving a missing status alone on a pass is a deliberate reconciliation decision.

Root's pending decision: a job that repairs wrong statuses must not create one.
Checks still running are not a verdict; writing failure can make a passing PR
red until a later event or sweep, the fault reconciliation is meant to remove.
An old success while checks re-run is delayed, not lost: completion supplies a
verdict; if its event publisher misses it, the next eligible reconciliation can
write the completed failure. Nothing merges on this aggregator alone: the merge
procedure reads every check on the exact head. Pending belongs to event publishers,
whose behavior is unchanged.

<!-- reconciliation-transitions:end -->

The scheduled job turns red only for an issued status write that remains
unverified or uncorrected. A per-PR journal records before/after state and actual
write acknowledgement; the policy's publication callback signals completion of
its verify/correct path. The journal reads back that outcome and never invents
a replacement verdict outside the policy. A successful policy correction is
logged and does not make the job red. Unresolved writes, failed corrections, or
acknowledged corrections whose readback is still wrong do make it red. A lost
write acknowledgement is checked: no observed change is a clean stop; an
observable accepted write must be verified or corrected. An uncertain success
whose acceptance cannot be checked or corrected is reported as unverified.

Pre-write API errors leave the PR unreached with its reason, including errors
the policy catches internally; infrastructure errors must not manufacture a
policy-failure status. Rate limits, 5xx responses and allowance exhaustion stop
cleanly unless they leave this run's own issued write unresolved. A PR-list or
initial rate-limit read failure ends cleanly with nothing evaluated. Ordinary
refusals, superseded heads and verified changed-context failures are not red.
`core.summary` records PRs evaluated, acknowledged/observable status changes
(before → after and verification), unreached PRs with reasons, requests used,
and the stop reason. Logs retain the detailed findings and correction lines.

The no-install contract walks the runtime module's transitive relative import
closure, including literal dynamic imports and `require` calls. Every external
specifier must be a `node:` built-in; packages are rejected by an executable test.

This covers main cap reductions, paths-filtered events and interrupted success
writes. It also clears a shared-head failure once a refusing peer closes or
retargets away from `main`, including a retarget during a previous evaluation.
For N current non-draft PRs into `main`, S = ceil(N/5). Run number R selects
PRs whose number modulo S equals (R - 1) modulo S. Membership depends on PR
number rather than list position, so a peer opening or closing cannot move a
continuously eligible PR between buckets while S stays constant. While S stays
constant for S consecutive runs, every continuously eligible non-draft PR is
visited within S runs, provided its bucket finishes within the request/time
budget. A run replaced while pending (see the concurrency group below)
extends that bucket's gap to at most 2S - 1 runs. The staleness period is ceil(N/5) runs as a function of N (60 PRs: 12
runs; two PRs: S = 1 and both selected every run). S changes only when N crosses
a multiple of five. Under adversarial churn that flips S every run there is
no hard bound. Unreached PRs are explicitly reported on every completed run.

Buckets can be uneven. Within a bucket, ascending SHA-256(sweep:PR-number)
orders visits, with PR number breaking a hash tie; sweep = floor((R - 1)/S).
Each priority depends only on that PR's own number and the sweep, so peer churn
cannot manipulate a positional rotation. This stateless order needs no saved
cursor or additional storage/API permissions. List-time drafts are excluded
before computing N/S and receive no direct PR reads or visits from the runner.

Budget truncation has a conditional expected bound, not a finite worst-case
bound. Model SHA-256 priorities as independent uniform ranks for distinct
sweep values, assume churn is not chosen in response to those ranks, and
assume at least the first visit completes each selected run. For a fixed
bucket of k eligible PRs with one completed visit per distinct sweep,
P(T > m) = (1 - 1/k)^m and E[T] = k, where T and m
count distinct sweep values, not repeated visits with the same sweep. With
at most B eligible members the corresponding modeled upper bounds are B
distinct sweeps and (1 - 1/B)^m. The S*B runs estimate requires S fixed.
A change in S can repeat a sweep value or move it backward, reusing priorities
and correlating visits; those visits cannot be counted as independent trials.
For example, R=1 with PRs {1,2,3,4,5} has S=1/sweep=0; adding #6 before R=2
gives S=2/sweep=0 and bucket {1,3,5}. PR #1 misses both visits with modeled
probability 2/3, not (4/5)^2 = 0.64. Sol found no permanent-starvation path
once S stabilizes, but no finite worst-case bound is claimed. For fixed S,
B=5 and one completed visit per distinct sweep: expected wait 5 sweeps;
after 31 distinct sweeps the modeled miss probability is 0.000990352 (0.099%).
Sol's exact five-PR #2/#6 churn trace visits #3 on run 5 in the regression.
A stable 60-PR example (S=12, B=5) has expected wait at most 60 runs per PR;
after 720 runs, the modeled union bound for any of those 60 still waiting is
60*(4/5)^60 = 0.000091950 (under 0.01%). These are model estimates, not a
deterministic coverage guarantee. Even with constant S, no finite worst-case
bound is claimed under truncation or rank-adaptive churn. The S-run bound
above still applies when selected buckets complete in full; the S-flip
disclosure and unreached report still apply. Budget stops or persistently
unfinished evaluations extend repair. An excluded head with no eligible peer
is not revisited, and
eligibility can change after the live check. API staleness and scheduler delays
remain outside the protocol's guarantees.

The client counts every real REST request through Octokit's request hook and
uses `X-RateLimit-Remaining` to reduce its allowance when other publishers spend
the shared repository quota. The 150-request floor gates only admission of a
new PR evaluation or an actual success write. It never blocks an admitted
write's verification reads or failure correction, even below the floor.
Before success, admission requires 150 + E + 4 + 1 requests: E is the actual
request count spent since this PR's admission (reserving a fresh SHA-wide
evaluation, including observed pagination); the named four-request cleanup
reserve covers a triggering-PR verify GET, a current-status GET and a failure
correction POST and post-correction status readback GET; one further request
writes success. Policy correction and its readback can use the floor.
An insufficient allowance
skips success and reports the PR as unreached. The request hook only counts and
observes quota; it cannot turn an unfinished success verification into a clean
budget stop. Reads and corrections already in progress may spend below 150.
This reservation does not lock the shared API quota or bound new associations
and pagination appearing concurrently; API exhaustion or outages can still
prevent correction and fail the job.
A soft eight-minute deadline stops new evaluations before the ten-minute job
timeout. Budget/time stops report every known unreached PR and are successful
job outcomes when no write remains unresolved; a failed PR-list read also
reports that the census is incomplete. A partially evaluated PR remains unreached. Only
repository metadata and immutable SHA-addressed blobs are cached within a run;
PR, review, association and status reads stay live, including every verify read
in the complete policy log. Runs are serialized in the workflow-level
`ci-budget-reconcile` group with `cancel-in-progress: false`: without it, a
manual dispatch during a scheduled run, or a delayed cron run, could overwrite
the running sweep's write and turn that run's readback red. A running sweep is
never cancelled; GitHub may replace a waiting run, which is harmless because
buckets rotate by run number: the replaced run's bucket is covered on the next
rotation, up to S runs later, and event publishers stay unqueued. Cost is about one one-minute
public-repository job per hour; actual duration depends on the open PR census.
The workflow appears under `otherEvents` in the census and budget report and
does not consume `typicalPrJobs`.

With no queue, a storm of events or re-runs could occupy the 20 runner slots;
events of these kinds are rare. Existing three-minute timeouts are unchanged,
and there is no reserved runner headroom.
