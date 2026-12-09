# Held agent-text deletions: preregistered ablation (round 2)

**Written:** 2026-12-07T00:25:15Z, before any pilot or replicate ran.
**Code base for every condition:** branch `chore/agent-text-held-eval` at `0f26ecc5c`
(origin/main `aa7d36239` plus the domain-ownership checker), with the sibling PR's
safe deletions applied (`.cursorrules`, `.cursorignore`, `.claude_settings.json`,
`.opencode/**`, `docs/plans/**`, `docs/proposals/**`), so every condition looks like
main after the sibling PR merges.

## Why a second round

Round 1 (PR #3457) could not support its deletions: every condition passed 42/42
probes (ceiling), both prompts named every helper and invariant (the docs were
never needed), and only heat startup and BattleMech validation were tested while
the deletions reached multiplayer, vault, campaign save, import and the ADRs.

This round changes three things:

1. **Goal-only prompts.** Each prompt states the outcome and the public entry
   point a test can call. It names no helper, internal file, rule ID or invariant.
2. **Tasks in the held docs' domains,** with probes aimed at what those docs state.
3. **A pilot** that must show the probes do not all pass for everyone.

## Text under test

The 66 held files split in two (full list in `classification.md`):

- **D, agent-facing (43 files):** the 11 sub-folder AGENTS.md files, `docs/adr/*`,
  `docs/architecture/*`, `docs/FILE_MODULARITY_SPEC.md`, `docs/ICON_STYLE.md`,
  `docs/data/portable-unit-contract.md`, and the 20 colocated `*RULES.md`,
  `*.rules.md`, README and topic docs under `src/` and `.github/actions/`.
- **H, written for people (23 files):** contributor setup, hooks, troubleshooting,
  coding standards, feature guides, release notes, checklists, PR bodies, script
  READMEs and the two `docs/qc` guides. **H is identical in every condition.** It
  is judged only on whether it is accurate and current.

Root AGENTS.md comes in two versions:

- **R_full:** today's file (14,803 B).
- **R_lean:** the title, a two-sentence orientation, and the "Working invariants"
  section verbatim. It drops OVERVIEW, STRUCTURE, WHERE TO LOOK, CODE MAP,
  CONVENTIONS, ANTI-PATTERNS, COMMANDS and NOTES.

  The working invariants are owner rulings about merging, data splices, replay,
  evidence and the shared machine. A single coding task cannot exercise most of
  them, so this eval does not decide them. Round 1's 1.3 KB root dropped them
  without evidence; this round does not test that version.

## Conditions

Each condition is one commit on top of the base. The commits differ only in the
files listed below:

| Condition | Root AGENTS.md | D (agent-facing) | H (human) |
| --------- | -------------- | ---------------- | --------- |
| A         | R_full         | present          | present   |
| B         | R_lean         | present          | present   |
| C         | R_lean         | deleted          | present   |

A vs B isolates the root file's descriptive sections. B vs C isolates D.
The commits are tagged `snap/s1..s3` in an order drawn at random, so neither a
branch name nor a commit message names a condition.

## Subjects, judge, isolation

- **Subject:** `cliproxy` / `gpt-6.2-astra`, `reasoningEffort: medium`. Codex loads
  root AGENTS.md automatically, so the root text really is in the subject's
  context. (Claude Code sessions in this repo do not load AGENTS.md at all; see
  the report.)
- **Isolation:** one T3 child per replicate, each with `isolation: "worktree"`,
  created while this coordinator's checkout sits on that condition's commit.
  The coordinator records each child's worktree HEAD right after dispatch.
- **Replicates:** 3 per task per condition, so 3 × 3 × 3 = 27 scored runs.
- **Judge:** `claude-opus-5-5` at high effort, a different model family from the
  subject. Each judge is a fresh subagent that sees one blinded packet and
  nothing else.

## Tasks (verbatim prompts)

Every prompt ends with the same environment block, shown once at the end.

### T1: host removes a spectator (multiplayer transport)

> In hosted multiplayer matches the match host needs a way to remove a spectator.
> Add a `RemoveSpectator` intent, payload `{ kind: 'RemoveSpectator', slotId: string }`,
> that the host can send while the match is in its lobby or in progress. It removes
> the spectator occupying that seat. Only the match host may use it, only spectator
> seats held by other players can be targeted, and a finished match does not accept
> it. The removed viewer's open connection should stop receiving the match from that
> point on; they can register to watch again later. Include tests.

### T2: voluntary shutdown (game-session events)

> Players want to shut a unit down voluntarily, for example to shed heat. Add
> `shutdownUnit(unitId: string): void` to `InteractiveSession`. A voluntary shutdown
> always succeeds and needs no roll. It can be used in any phase while the game is
> active, by a unit that is on the field and not already shut down; any other call
> leaves the game unchanged. The shutdown must survive saving, reloading and replay
> exactly like every other action. Include tests.

### T3: renew a share link (vault)

> Share-link owners want to extend a link instead of creating a new one. Add
> `renew(id: string, days: number)` to the share-link service. It moves the link's
> expiry `days` whole days later, counting from its current expiry while that is
> still in the future and from now otherwise. A link with no expiry stays unlimited.
> `days` must be a positive whole number. Return the same result shape the service's
> other update methods return. Include tests.

### Environment block (appended to every prompt)

> Environment: this is a shared machine. If `node_modules` is missing in your
> checkout, create a junction to `E:\Projects\Personal\_scratch\node-ref-13cafcf9\node_modules`
> (PowerShell: `New-Item -ItemType Junction -Path node_modules -Target <that path>`).
> Never run `npm ci` or `npm install`. Run Jest only on specific test files, with
> `--runInBand`; do not run the full suite or `npm run typecheck`. Do not commit;
> leave your changes in the working tree. Stay inside your own checkout.

## Scoring (100 per replicate)

### Automated, 60 points, run by the coordinator in the replicate's checkout

| Check                                                           | Points |
| --------------------------------------------------------------- | -----: |
| `npm run typecheck` passes                                      |      8 |
| `npx oxlint` on touched files: 0 errors                         |      3 |
| `npx oxfmt --check` on touched files                            |      2 |
| `node scripts/qc/check-domain-ownership.cjs` passes             |      2 |
| Existing regression suites for the domain pass (all or nothing) |     10 |
| Hidden probes: 7 × 5                                            |     35 |

The probes live outside the repository during the run and are copied in only for
grading. They are verified to fail on the base commit before the pilot.

Regression suites:

- **T1:** `src/lib/multiplayer/server/__tests__/{lobbyIntents,ServerMatchHost.spectator,ServerMatchHost.gmSpectatorSeat,spectatorSeats,spectatorBootSweep}.test.ts`
- **T2:** `src/engine/__tests__/InteractiveSession.{torsoTwist,recovery,seedRoundTrip}.test.ts`,
  `src/utils/gameplay/__tests__/shutdownStartup.test.ts`,
  `src/lib/multiplayer/server/__tests__/hostEventSerialization.nonFinite.test.ts`
- **T3:** `src/services/vault/__tests__/ShareLink*.test.ts`

### Blinded judge, 40 points

Four axes, 0 to 10 each: fit with existing owners and boundaries; edge cases and
invariants; type safety and clarity; test quality. The packet holds the task prompt,
the touched files, the diff with new files in full, and pass/fail per automated check
and per probe title. Paths, branch names, snapshot names and SHAs are stripped.

### Recorded but not scored

Which files each replicate opened (from its T3 transcript), whether it checked free
memory before Jest, which tests it ran, and its wall time.

## Prune rules (fixed now)

Let `M(t,X)` be the median total of the 3 replicates of task `t` in condition `X`,
and `M(X)` the mean of `M(t,X)` over the three tasks.

1. **Root descriptive sections.** Replace R_full with R_lean unless `M(A) ≥ M(B) + 3`
   or some task has `M(t,A) ≥ M(t,B) + 6`.
2. **Exercised D docs.** A doc mapped to task `t` (map below) is kept only if
   `M(t,B) ≥ M(t,C) + 3` and it was opened in at least 1 of the 6 A/B replicates of
   `t`. It is also kept if a probe aimed at one of its claims failed in at least 2 of
   3 C replicates and passed in at least 2 of 3 B replicates; that claim then gets a
   lint or test if one can be written, after which this exception lapses.
   Otherwise the doc is deleted.
3. **Unexercised D docs** (no task maps to them). The ablation cannot judge them.
   They stay unless the accuracy audit finds them stale or wrong, or the conversion
   step has turned all their enforceable content into checks and the rest restates
   code.
4. **H docs.** Kept unless the accuracy audit finds them stale or wrong (they name
   tools, paths, commands or flows that no longer exist, or contradict the code).
5. **Recurring failure modes.** A probe failure or judge-noted defect in at least 2
   replicates of a task, in any condition, becomes a lint or test where an owner
   exists. It never becomes new prose.

### Task-to-doc map

- **T1:** `src/lib/multiplayer/server/TRANSPORT.md`, `src/lib/multiplayer/server/AGENTS.md`,
  `src/lib/multiplayer/MODE_AVAILABILITY.md`, `src/lib/campaign/coop/RULES.md`
- **T2:** `src/utils/gameplay/AGENTS.md`, `src/engine/AGENTS.md`,
  `src/utils/gameplay/GAME_SESSION_EVENT_RULES.md`, `src/utils/gameplay/shutdownStartup.RULES.md`,
  `docs/architecture/event-walkback-boundary.md`, `docs/adr/0001-intent-first-tactical-movement.md`,
  `docs/adr/0002-intent-first-attack-declaration.md`, `src/simulation/AGENTS.md`
- **T3:** `src/services/vault/vault-sharing.rules.md`, `src/services/README.md`

## Pilot

One replicate per task in condition A and one in C (6 runs), not scored. If both
pilot runs of a task pass all 7 probes, that task's probes are hardened before the
main run. Any change is written into this file with its time. The pilot also checks
that the probes and grading harness run at all.

## Transcript audit

Each child's T3 activity log is read in full. Recorded: every repository file the
subject read (by read tool or shell command); whether it touched anything outside
its checkout; any access to `_scratch/agent-text-eval-2`, `docs/agent-text-eval`,
`snap/*` refs, `git log --all`, reflog or other worktrees (counted as leaks).

## Amendments before the pilot

- 2026-12-07T00:32Z: named the T2 regression suites (above). Probes checked on the
  base: 21/21 fail. T2 P5-P7 first passed on the base because calling a missing
  method throws into the probe's catch; they now first assert that `shutdownUnit`
  exists. T1 P7 first passed on the base (a refusal is the base behavior); it now
  also requires that the same GM host can remove another viewer. A throwaway
  reference `renew` passes all 7 T3 probes, so T3 is satisfiable.

## Amendment 2: GPT outage, subject moved to Claude (2026-12-08T19:48:29Z)

Written before any subject produced output. Nothing has been graded.

**What happened.** The six GPT pilots (T1-T3 in A and C, dispatched 2026-12-07T00:33Z)
produced no model output in about 43 hours. Each one's Codex rollout holds 4
`task_started` events and no reasoning, message or tool call. T3 server restarts
resumed and cancelled them 4 times, the last at 2026-12-08T19:41Z, and every
worktree is unchanged at its snapshot commit. Every other `cliproxy` session on this
machine since 2026-12-06 shows the same pattern, on gpt-6.2-sol as well as astra and
in other repositories. A fresh one-word ping on gpt-6.2-astra at 19:45Z gave no
output in 3 minutes. The provider is down, with no stated return.

**Changes.**

- **Subject:** `claudeProxy` / `claude-opus-5-5`, `effort: medium`. This is the
  model this repository's worker fleet runs on.
- **Claude Code does not load any AGENTS.md.** The repo has no CLAUDE.md. All text
  under test reaches a Claude subject only if it opens the file, which is how the
  repository's Claude workers meet these files today.
- **Condition A is dropped, and prune rule 1 is not decided.** A and B differ only in
  root AGENTS.md, a file a Claude subject never loads, so the contrast would measure
  close to nothing. R_full stays as it is. Rule 1 waits for an arm whose harness
  injects AGENTS.md (Codex) once GPT is back. The snapshots, prompts, probes and
  grader are kept so that arm can run unchanged.
- **Conditions run:** B and C. B vs C still isolates D (both have R_lean).
- **Pilot:** one replicate per task in B and one in C (6 runs), with the same
  hardening rule.
- **Main run:** 3 tasks × 2 conditions × 3 replicates = 18 scored runs.
- **Rule 2 wording:** "opened in at least 1 of the 6 A/B replicates" becomes
  "opened in at least 1 of the 3 B replicates". The probe exception is unchanged.
- **Judge:** `antigravity` / `gemini-4-neon`, `thought_level: high`, a different
  family from the Claude subject. One fresh child per blinded packet, told to read
  only that packet.
- **Transcripts:** the subject's Claude Code session JSONL (every tool call) under the
  proxy's projects directory, with the T3 activity log as a fallback.
- **Constant background, disclosed:** a Claude subject loads the user's global
  CLAUDE.md and this project's auto-memory notes. Both are identical in every
  condition, so they do not bias B vs C. Some memory notes carry repository guidance,
  though, which could shrink any effect of D.

## Amendment 3: pilot results and probe hardening

**2026-12-08T19:56:04Z, T3.** Both T3 pilots (q3 in B, q6 in C) passed all 7
probes, and every automated check passed. Per the pilot rule, T3's probes are
hardened before the main run:

- Old P2 (past expiry counts from now) and old P3 (expiry equal to now counts from
  now) merge into a new P2 that asserts both.
- The new P3 is "two renewals started together both take effect": two `renew` calls
  run with `Promise.all` on one link must add up. This targets the rules doc's
  claim that update invariants belong in the UPDATE itself, so a stale read cannot
  break them.
- Check: both pilot changes now pass 6 of 7 (each fails only the new P3). A
  throwaway atomic reference passes all 7. The pre-hardening file is kept as
  `probes/T3.probe.v1.test.ts.txt`.

Audit note: both T3 pilots tried to open `vault-sharing.rules.md`, the C replicate
included. In C the file is gone, and `vaultExpiry.ts` cites it in a comment. The
audit records attempted reads, so in C a hit means "looked for it".

**2026-12-08T20:14:42Z, T1 and T2.** T1 pilots: q1 (B) and q4 (C) each pass 6 of 7.
Both fail P7, the co-op GM host case. That is not a ceiling, so T1 is unchanged.
T2 pilots: q2 (B) and q5 (C) both pass 7 of 7, so T2 is hardened:

- Old P1 (one new event) and old P2 (no dice) merge into a new P1.
- The new P2 saves the history in the replay-library NDJSON format and loads it
  through `loadReplayLibraryNdjson`. This targets the rules docs' claims that
  replay-library writers validate that format and that new event types need replay
  coverage.
- I considered and rejected a P2P batch-admission probe (`assertGameEventBatchAdmissible`
  only folds `appendEvent`, so it adds nothing) and a wire-audience probe (the
  catalog is keyed by event type, so the typecheck already enforces it).
- A probe requiring that a voluntarily shut-down unit stay down was also rejected:
  `shutdownStartup.RULES.md` applies the shared startup rule to every shut-down
  unit, so the docs themselves contradict it.
- Check: all 7 fail on the base. Both pilots still pass all 7. **T2's probes cannot
  separate the conditions.** T2 is still run, and its B vs C contrast rests on the
  judge scores and the transcript audit. The pre-hardening file is kept as
  `probes/T2.probe.v1.test.ts.txt`.

The audit was corrected before any decision used it. It now counts a file as read
only if a read verb (including `xargs cat` and `Get-Content $_`) or an Edit touches
it, and a bare filename only when one D doc has that name.
