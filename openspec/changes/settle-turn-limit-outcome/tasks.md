## Implementation

- [x] Record the MegaMek 48fcb2f64 rule: VictoryHelper.java:122-127 resolves victory points when the game turn limit expires; :243-246 ends an expired game in a draw; VictoryPointVictory.java:180-199 draws on tied or scoreless victory points.
- [x] Write failing tests first: turn limit with both sides standing, unequal damage and unequal survivors draws on the calculator, quick results, interactive finalization, auto-resolve, runner GameEnded and winner-helper paths; early elimination and recorded winners stay unchanged.
- [x] Add `resolveTurnLimitWinner` and route the calculator, `determineWinner`, `checkVictoryConditions`, `GameEngine.determineWinnerFromState` and the runner GameEnded winner through it.
- [x] Delete the damage tie-break (`isTurnLimitDraw`, `TURN_LIMIT_DRAW_TOLERANCE`) and its tests; delete the turn-limit survivor comparisons.
- [x] Rebaseline the C4 auto-resolve baseline for seed 12345 with replay-identity proof.
- [x] Fold a stored pre-change log (GameEnded `turn_limit`, damage-rule winner `player`) through `deriveState` and assert the recorded winner on `calculateGameOutcome`, `derivePostBattleReport`, `deriveReplayState` and `replayToSequence` (Fable ruling 2026-12-09, condition 1).
- [x] Re-mint `e2e/scenario-packs/campaign/maintenance-repairbay` and run every spec that loads it on an E2E-mode production build (Fable ruling 2026-12-09, condition 2).

## Follow-up outside this change

- [ ] On archive, update the non-requirement prose in `game-engine-orchestration` (Winner Determination Logic sample, Edge Cases "Turn Limit Reached with Equal Counts", Performance note) to the draw rule.
- [ ] Victory point scoring, when scenarios gain an in-battle tally, resolves inside `resolveTurnLimitWinner`.
- [ ] Damage-dealt adjudication as an opt-in rule option (Phase 7).

## Verification evidence

Evidence: `E:/Projects/Personal/_scratch/sm-audit-reports/gap6-turn-limit/`.

- Red on base 8a94c3ac2: the parity suite failed 5 of 9 (calculator, quick results, interactive, auto-resolve and winner helpers returned `player`); the runner GameEnded case already drew. The new auto-resolve test failed (winner `player`).
- Green: parity 11/11 (including the stored-log fold test and the final-turn elimination test); GameEngine 42/42; GameOutcomeCalculator 38/38; victory-spec-coverage 11/11; gameState 52/52; unitLifecycle.characterization 24/24.
- Baseline: seed 12345 (turn limit, 20 turns) moved from winner `opponent`, events `b0d824117f9c7cdff7f78ff4a1d9aa54d1a6139a5557a85b7bb31f55c3f9399a` to winner `draw`, events `ea0c95e235a4bcdaddaf5e2e2f8da5c4383decb0d2b512d68d69967775821036`; units `ef7ae9e2…` and 12 declarations unchanged. Restoring only the GameEnded winner reproduces `b0d82411…`; GameEnded is the single, final event. Captured twice with identical values. Seed 42 (destruction) unchanged.
- Mutant: making the calculator ignore recorded `turn_limit` results fails both recorded-winner tests; restored.
- Final-turn elimination (D-turnlimit a): at `turn == turnLimit` with one side destroyed, the calculator, `determineWinner` and `GameEngine.determineWinnerFromState` name the survivor, and so does `checkVictoryConditions` after the final turn; the result is not a draw. Moving the turn-limit check ahead of elimination in each path turns the test red (4/4 mutants); restored. On a map without markers, `determineWinner` and `checkVictoryConditions` decide elimination in `evaluateObjectiveOutcome`, so their mutants move the check ahead of that call.
- Product decision D-turnlimit (owner, 2026-12-09): a side eliminated on the final turn wins; a campaign turn-limit draw gives no prestige win credit, no morale win or loss, no kill-XP win credit, and `playerWon` is false.
- The reader set (85 suites), the guarded typecheck and the commit hook ran under the C4 lane lock; the commit exists only if the reader set and typecheck passed.
- After merging main (a523d6dbd, then d84596ec3): the reader set (86 suites, 1019 tests) and the guarded typecheck passed on each merged head.
- Pack re-mint on d84596ec3; recapture passes. After mapping fresh ids and masking wall-clock timestamps, two leaves differ: provenance `battles[2].winner` `opponent` → `draw`, and the company morale transition reason "4 recent defeat(s)" → "3 recent defeat(s)". A draw is not a defeat (`gatherMoraleSignals.ts:68-74`); the transition (steady → unhappy, same day) and every other field are unchanged. The contract status in this pack is Failed, settled by battle 1. Fable ruling: commit.
- E2E-mode production build (mm-data v0.3.1 assets): the `maintenance-repairbay` parity spec and the manifest guard 6/6; quick-play, encounter-flow, seed-reproducibility and encounter-combat-continuity 25/25; no retries.
