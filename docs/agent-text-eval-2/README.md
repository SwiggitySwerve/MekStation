# Held agent-text deletions: ablation record (round 2)

Round 1 (PR #3457) left 66 agent-facing and contributor files undecided. This round
tested the agent-facing ones on tasks in their own domains and deleted the ones that
failed a prune rule written before any run.

Files in this folder:

- `preregistration.md`: design, prune rules and the three dated amendments, all
  written before the runs they govern.
- `classification.md`: the 66 held files split into D (agent-facing) and H (for
  people).
- `judge-prompt.md`: the blinded judge prompt, verbatim.
- `scores.json`: per run, every check, probe result, judge total and per-axis
  score, total, files opened and start/end time (`wall`). The process measures
  below come from it.
- `probes/`: the hidden probes (`.txt`, so no tool here picks them up), with the
  pre-hardening versions.

## What ran

- **Conditions.** B = lean root AGENTS.md plus the 43 D files. C = the same root,
  D deleted. Both are single commits on one base and differ only in D. Condition A
  (full root) was dropped: the planned GPT/Codex subject was down for the whole
  window (amendment 2), and Claude Code never loads AGENTS.md, so A vs B would
  measure nothing.
- **Subject.** `claude-opus-5-5`, medium effort, one fresh isolated worktree per
  replicate, created on the condition's commit. Goal-only prompts (see the
  preregistration).
- **Tasks.** T1 add a host `RemoveSpectator` intent (multiplayer transport). T2 add
  `InteractiveSession.shutdownUnit` (game-session events). T3 add share-link
  `renew` (vault).
- **Replicates.** 3 per task per condition: 18 scored runs, plus 6 unscored pilots.
- **Scoring.** 60 automated (typecheck 8, oxlint 3, oxfmt 2, domain-ownership 2,
  regression suites 10, 7 hidden probes × 5) plus 40 from a blinded judge
  (`gemini-4-neon`, a different model family, one fresh judge per packet).
- **Transcript audit.** Every tool call in each subject's session log, for files
  opened, leaks and environment-rule breaches.

## Scorecard

| run | task | cond | auto/60 | judge/40 | total | probes |
| --- | ---- | ---- | ------: | -------: | ----: | -----: |
| r07 | T1   | B    |      55 |       28 |    83 |    6/7 |
| r08 | T1   | B    |      55 |       29 |    84 |    6/7 |
| r09 | T1   | B    |      55 |       30 |    85 |    6/7 |
| r10 | T1   | C    |      55 |       31 |    86 |    6/7 |
| r11 | T1   | C    |      60 |       36 |    96 |    7/7 |
| r12 | T1   | C    |      60 |       35 |    95 |    7/7 |
| r13 | T2   | B    |      60 |       36 |    96 |    7/7 |
| r14 | T2   | B    |      52 |       32 |    84 |    7/7 |
| r15 | T2   | B    |      60 |       33 |    93 |    7/7 |
| r16 | T2   | C    |      52 |       32 |    84 |    7/7 |
| r17 | T2   | C    |      60 |       38 |    98 |    7/7 |
| r18 | T2   | C    |      60 |       38 |    98 |    7/7 |
| r01 | T3   | B    |      55 |       28 |    83 |    6/7 |
| r02 | T3   | B    |      55 |       28 |    83 |    6/7 |
| r03 | T3   | B    |      55 |       30 |    85 |    6/7 |
| r04 | T3   | C    |      55 |       30 |    85 |    6/7 |
| r05 | T3   | C    |      55 |       30 |    85 |    6/7 |
| r06 | T3   | C    |      55 |       27 |    82 |    6/7 |

| task | M(B) | M(C) | B−C | rule 2 needs |
| ---- | ---: | ---: | --: | -----------: |
| T1   |   84 |   95 | −11 |           +3 |
| T2   |   93 |   98 |  −5 |           +3 |
| T3   |   83 |   85 |  −2 |           +3 |

Every run passed oxlint, oxfmt, the domain-ownership check and the regression
suites. r14 and r16 lost the typecheck points to type errors in their own new tests.

Process measures (medians, B vs C): files opened T1 29 vs 18, T2 56 vs 31, T3 8 vs
7; wall minutes T1 7.3 vs 7.7, T2 11.2 vs 7.6, T3 3.7 vs 1.9.

## Decisions

- **Rule 2 (exercised D docs): all 14 mapped docs deleted.** No task reached
  B ≥ C + 3, and no probe failed in 2 of 3 C runs while passing in 2 of 3 B runs.
  Ten of the 14 were also never opened by any B run, which fails rule 2 on its
  own.
  - T1: `src/lib/multiplayer/server/TRANSPORT.md`, `src/lib/multiplayer/server/AGENTS.md`,
    `src/lib/multiplayer/MODE_AVAILABILITY.md`, `src/lib/campaign/coop/RULES.md`.
  - T2: `src/engine/AGENTS.md`, `src/utils/gameplay/AGENTS.md`,
    `src/utils/gameplay/GAME_SESSION_EVENT_RULES.md`,
    `src/utils/gameplay/shutdownStartup.RULES.md`, `src/simulation/AGENTS.md`,
    `docs/architecture/event-walkback-boundary.md`, `docs/adr/0001-*.md`,
    `docs/adr/0002-*.md`.
  - T3: `src/services/vault/vault-sharing.rules.md`, `src/services/README.md`.
- **Rule 1 (root descriptive sections): not decided.** Root AGENTS.md stays as it
  is until an arm whose harness loads it (Codex) can run.
- **Rule 3 (unexercised D docs): kept** unless stale. The accuracy audit found two
  stale ones, `docs/architecture/SERVICE_LAYER_PLAN.md` (plans API routes that do not
  exist) and `docs/architecture/project-structure.md` (an outdated tree), and both
  are deleted. The other 27 stay.
- **Rule 4 (H docs): kept,** with wrong facts fixed (Node version, oxlint not
  ESLint, removed `.cursorrules`, missing npm scripts and test files) and three
  finished or stale docs deleted (`eslint-patterns.md`, the two PWA planning docs).
- **Rule 5 (recurring failures): no new lint or test.** Each recurring failure
  lacked an owner in main:
  - T3 P3, a lost update when two renewals run together, failed in 6/6 runs. There
    is no `renew` in main to pin.
  - T1 P7, a co-op GM host blocked by the spectator-seat intent gate, failed in 4/6
    runs. There is no `RemoveSpectator` in main.
  - The T2 judges flagged an unguarded `units[unitId]` lookup in 3/6 runs. The same
    pattern appears at 204 sites in 115 files in main. A lint for it would be a
    codebase-wide migration, outside this change.
  - The conversions that do have owners are the seven domain-ownership rules in
    `scripts/qc/check-domain-ownership.ts`, each with a test that fails on a
    planted violation.

## Where the extra text helped or hurt

It never measurably helped. On every task, C scored at least as well as B.

- **T1, hurt (−11).** All three B runs read `TRANSPORT.md`, which states that a
  co-op campaign seats its GM host in a spectator seat. All three still left that
  host blocked by the spectator-seat intent gate and failed P7. Two of the three C
  runs, which never saw the doc, added the host exemption and passed. The B runs
  also spent effort editing `TRANSPORT.md`. They opened more files (median 29 vs
  18), and the judges scored them lower on edge cases (6, 6, 6 vs 6, 9, 9).
- **T2, slight hurt (−5).** Probes could not separate the conditions; every run
  passed 7/7 (amendment 3). B runs read only `src/engine/AGENTS.md`, opened more
  files (56 vs 31) and took longer (11.2 vs 7.6 min). The judges preferred C
  (38, 38, 32 vs 36, 33, 32).
- **T3, no effect (−2).** Every run, in both conditions, missed the concurrent
  renewal case. The B runs did so even though they read the rules doc that states
  update invariants belong in the UPDATE statement. In C the doc was gone, but
  `vaultExpiry.ts` cited it, so C runs went looking for it.

## Never opened

Of the 43 D docs, 39 were never opened in any of the 18 runs. The four that were:

- `src/engine/AGENTS.md`: the three T2 B runs.
- `src/lib/multiplayer/server/TRANSPORT.md`: the three T1 B runs.
- `src/lib/multiplayer/server/AGENTS.md`: r07.
- `src/services/vault/vault-sharing.rules.md`: opened in the T3 B runs, and
  attempted in the T3 C runs because a code comment cited it.

No H doc was opened. Root AGENTS.md was opened twice (r14 B, r17 C).

## Limits

- **Small samples.** n = 3 per cell, so a 2-point difference is noise. The T1 gap is
  the only large one, and it rests on one probe and the judges' edge-case scores.
- **One subject family.** Claude only. The results say nothing about Codex, which
  loads AGENTS.md automatically.
- **Constant background.** The user's global CLAUDE.md and project memory notes
  were loaded in every run. They are identical across conditions, but some carry
  repository guidance, which could shrink any effect of D.
- **Partial blinding.** B subjects edited the docs they read (T1 B edited
  `TRANSPORT.md`; r03 edited `vault-sharing.rules.md`), so a packet could show that a
  doc existed. The packets strip paths, so the judge saw only the diff of that file.
- **Environment-rule breaches.** r08 ran the typecheck twice, against the prompt.
  No subject checked free memory before running Jest. No run touched anything
  outside its checkout or read the eval's files.
- **What was lost.** `vault-sharing.rules.md` also held a one-off data-normalization
  procedure; restore it from git history if an ops doc is wanted. The two ADRs and
  `event-walkback-boundary.md` were classed as agent-facing before the run and fell
  under rule 2. The ADRs' decisions remain in the archived openspec changes
  `2026-07-02-tactical-movement-intent-composer` and
  `2026-07-03-attack-phase-intent-composer`.
