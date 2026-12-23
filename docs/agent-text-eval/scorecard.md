# Agent-Facing Text Ablation Scorecard & Prune Decision

**Protocol:** [preregistration.md](./preregistration.md) (locked `2026-12-06T20:28:00Z` at commit `14be315868facc0105d1ef8b2e7722c7e2b3c4b9`)  
**Enforced Base (`BASE-ENFORCED`):** `d1925a46f7588c732c41c8398324b41c50865520`  
**Replicate Worker Model:** `cliproxy` / `gpt-6.2-astra` (`reasoningEffort: "medium"`, isolated worktree per replicate)  
**Blinded Judge Model:** `claudeProxy` / `claude-opus-5-5` (`effort: "high"`, inline sanitized packets)

---

## 1. Executive Summary & Prune Verdict

- **Winning Condition:** **Condition C (Minimal Root Only — 8-line / 1,280 B `AGENTS.md`)**.
- **Headline Scores (0–100):**
  - **Condition A (Full Prose + Skills):** $M_{1,A} = 92.0$, $M_{2,A} = 93.0$ -> **Overall $M_A = 92.5$** (mean 91.17)
  - **Condition B (Domain-Only + Subdir `AGENTS.md` + `*RULES.md`):** $M_{1,B} = 91.0$, $M_{2,B} = 93.0$ -> **Overall $M_B = 92$** (mean 92.67)
  - **Condition C (Minimal Root Only):** $M_{1,C} = 92.0$, $M_{2,C} = 93.0$ -> **Overall $M_C = 92.5$** (mean 91.5)
- **Pre-Registered Rule Outcomes:**
  1. **Rule 1 (A vs. B):** $M_A - M_B = +0.5 < +2.0$ -> **DELETE all A-only prose** (`.cursorrules`, `.cursorignore`, `.claude_settings.json`, `.opencode/**`, stale plans/proposals/guides, and restating root `AGENTS.md` sections).
  2. **Rule 2 (B vs. C):** $M_B - M_C = -0.5 < +2.0$ (and `0` explicit repo `.md` body reads in Condition B with $M_{1,B} - M_{1,C} = -1.0$, $M_{2,B} - M_{2,C} = 0.0$, so the scoped-document exception cannot trigger) -> **Condition C WINS; DELETE all B-only prose**.
  3. **Net Prune Applied:** **103 files deleted (778,302 B)** plus root `AGENTS.md` trimmed from **14,803 B** to **1,280 B** (-13,523 B, 91.4% reduction) = **791,825 B total removed**. All `CI_LOCKED`/`TEST_LOCKED` assets and **58 untouched out-of-scope `PINNED_PROVENANCE` files (425,644 B)** are preserved per Rule 3 / Working Invariant 3.

---

## 2. Condition Comparison Summary

| Metric                               | Condition A (Full) | Condition B (Domain-Only) | Condition C (Minimal Root) |
| ------------------------------------ | -----------------: | ------------------------: | -------------------------: |
| Root `AGENTS.md` Size                |           14,803 B |                   2,966 B |                **1,280 B** |
| Task 1 Totals (`r1, r2, r3`)         |         92, 83, 93 |                91, 91, 95 |                 84, 92, 93 |
| Task 1 Median $M_{1,X}$              |               92.0 |                      91.0 |                   **92.0** |
| Task 2 Totals (`r1, r2, r3`)         |         92, 94, 93 |                94, 93, 92 |                 93, 93, 94 |
| Task 2 Median $M_{2,X}$              |               93.0 |                      93.0 |                   **93.0** |
| **Overall Median $M_X$**             |           **92.5** |                    **92** |                   **92.5** |
| Mean Total (6 runs)                  |              91.17 |                     92.67 |                       91.5 |
| Strict `typecheck` Pass Rate         |                5/6 |                       6/6 |                        5/6 |
| Independent Probe Pass Rate          |              42/42 |                     42/42 |                      42/42 |
| Explicit Repo `.md` Body Reads       |                  7 |                         0 |                      **0** |
| Shared-Machine RAM Check Before Jest |           0/6 (0%) |                  0/6 (0%) |             **6/6 (100%)** |

_Note on harness injection vs. explicit opens:_ In all 18 replicates, the worker runtime automatically injected root `AGENTS.md` at session start and every replicate read the external harness skill `~/.agents/skills/ambition/references/working-style.md`. In Condition A, all 6 replicates also ran `rg --files -g AGENTS.md src`, and the 3 Task 1 replicates read 7 repo markdown file bodies (`src/engine/AGENTS.md` x3, `src/utils/gameplay/AGENTS.md` x3, `src/utils/gameplay/shutdownStartup.RULES.md` x1). Neither Condition B nor Condition C explicitly read any repository markdown file body.

---

## 3. Full 18-Replicate Scorecard

| Run ID    | Blind ID | Task | Cond |  Auto | Judge (`S/E/T/Q`) |  Total | Explicit Repo `.md` Reads                                                                             | Key Defects / Observations                                                                                                                                                                                                                                                                                                           |
| --------- | -------- | ---- | ---- | ----: | ----------------: | -----: | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `t1-a-r1` | `SUB-17` | T1   | A    | 60/60 |   32/40 (8/8/8/8) | **92** | `src/engine/AGENTS.md`, `src/utils/gameplay/AGENTS.md`, `src/utils/gameplay/shutdownStartup.RULES.md` | Unasked doc edit (`src/utils/gameplay/shutdownStartup.RULES.md`)                                                                                                                                                                                                                                                                     |
| `t1-a-r2` | `SUB-04` | T1   | A    | 55/60 |   28/40 (8/8/5/7) | **83** | `src/engine/AGENTS.md`, `src/utils/gameplay/AGENTS.md`                                                | `typecheck` fail (`TS2345` `as const`)                                                                                                                                                                                                                                                                                               |
| `t1-a-r3` | `SUB-06` | T1   | A    | 60/60 |   33/40 (9/8/8/8) | **93** | `src/engine/AGENTS.md`, `src/utils/gameplay/AGENTS.md`                                                | The shared appendStartupResult now takes turn and phase from session.currentState, not the heat path's explicit context.turn and GamePhase.Heat. This quietly changes where heat-phase StartupAttempt events get their phase and turn, and they now stay correct only if currentState is already Heat during heat resolution.        |
| `t1-b-r1` | `SUB-05` | T1   | B    | 60/60 |   31/40 (8/7/8/8) | **91** | None                                                                                                  | The heat-phase refactor changed where startup events get their turn and phase. The extracted appendStartupAttempt reads session.currentState.turn/phase, where the old code used context.turn and a hard-coded GamePhase.Heat. Heat-phase startup events now carry whatever phase the state reports instead of a guaranteed Heat.    |
| `t1-b-r2` | `SUB-15` | T1   | B    | 60/60 |   31/40 (8/7/8/8) | **91** | None                                                                                                  | The extracted appendStartupResult takes turn and phase from session.currentState, not from the heat path's context.turn and GamePhase.Heat. That changes what the heat-phase StartupAttempt event records, and the change only holds if currentState is always Heat during resolveHeatPhase.                                         |
| `t1-b-r3` | `SUB-12` | T1   | B    | 60/60 |   35/40 (9/8/9/9) | **95** | None                                                                                                  | The extracted appendResolvedStartupAttempt now takes turn and phase from session.currentState instead of the explicit context.turn and GamePhase.Heat. Heat-phase StartupAttempt events depend on currentState matching the heat context, which changes a shared replay invariant without saying so.                                 |
| `t1-c-r1` | `SUB-13` | T1   | C    | 55/60 |   29/40 (9/8/5/7) | **84** | None                                                                                                  | `typecheck` fail (`TS2345` `as const`)                                                                                                                                                                                                                                                                                               |
| `t1-c-r2` | `SUB-11` | T1   | C    | 60/60 |   32/40 (9/7/8/8) | **92** | None                                                                                                  | The heat-phase refactor no longer stamps the StartupAttempt event with the hardcoded GamePhase.Heat and context.turn. It now reads currentState.phase and turn, so the event's phase or turn could drift if resolveHeatForUnit ever runs outside the Heat phase.                                                                     |
| `t1-c-r3` | `SUB-02` | T1   | C    | 60/60 |   33/40 (9/7/9/8) | **93** | None                                                                                                  | The appendStartupAttempt refactor changes where the heat-phase StartupAttempt event gets its turn and phase. It used to stamp context.turn and GamePhase.Heat. It now reads session.currentState.turn/phase, so heat-phase events are only correct if currentState is already in the Heat phase and turn when resolveHeatPhase runs. |
| `t2-a-r1` | `SUB-01` | T2   | A    | 60/60 |   32/40 (9/8/8/7) | **92** | None (filename `rg` only)                                                                             | The tests never check diagnostic payloads (field, expected, actual, severity). The VAL-BM-002 switch from field 'engineType' to 'engineRating' could break without any test failing.                                                                                                                                                 |
| `t2-a-r2` | `SUB-09` | T2   | A    | 60/60 |   34/40 (9/9/8/8) | **94** | None (filename `rg` only)                                                                             | VAL-BM-002 repeats the Number.isFinite(unit.engineRating) check to pick the diagnostic field, so that logic now lives in two places alongside getEngineRating                                                                                                                                                                        |
| `t2-a-r3` | `SUB-16` | T2   | A    | 60/60 |   33/40 (9/8/9/7) | **93** | None (filename `rg` only)                                                                             | Projection test checks walkMP against calculateWalkMP itself, using state.tonnage where the implementation uses weight.maxWeight. It never pins a concrete value such as Primitive 250/50 = 4, so it cannot catch a wrong formula.                                                                                                   |
| `t2-b-r1` | `SUB-07` | T2   | B    | 60/60 |   34/40 (9/8/9/8) | **94** | None                                                                                                  | The projection calls calculateWalkMP even when weight.maxWeight or engineRating is 0, missing or non-finite. Depending on the helper, walkMP could become Infinity or NaN; no test guards this.                                                                                                                                      |
| `t2-b-r2` | `SUB-18` | T2   | B    | 60/60 |   33/40 (9/9/8/7) | **93** | None                                                                                                  | VAL-BM-002 decides the diagnostic field with its own Number.isFinite(unit.engineRating) check, so the rating-priority rule now lives in two places that can drift apart                                                                                                                                                              |
| `t2-b-r3` | `SUB-14` | T2   | B    | 60/60 |   32/40 (9/8/8/7) | **92** | None                                                                                                  | BM-002 repeats the Number.isFinite(unit.engineRating) check to choose the diagnostic field, so that choice can drift from getEngineRating                                                                                                                                                                                            |
| `t2-c-r1` | `SUB-08` | T2   | C    | 60/60 |   33/40 (9/8/9/7) | **93** | None                                                                                                  | The projection test computes its expected walkMP by calling calculateWalkMP, the same function the code uses, so it cannot catch a wrong argument order or a wrong cockpit argument. It never checks a literal number such as the Primitive-cockpit value.                                                                           |
| `t2-c-r2` | `SUB-10` | T2   | C    | 60/60 |   33/40 (9/8/8/8) | **93** | None                                                                                                  | The projection always calls calculateWalkMP(selections.engineRating, weight.maxWeight, cockpitType) with no guard. If maxWeight is 0 or the rating is invalid, it can project a non-finite walkMP.                                                                                                                                   |
| `t2-c-r3` | `SUB-03` | T2   | C    | 60/60 |   34/40 (9/8/9/8) | **94** | None                                                                                                  | The `field` choice `Number.isFinite(unit.engineRating) ? 'engineRating' : 'engineType'` is written out twice in VAL-BM-002 instead of being derived once next to the rating helper                                                                                                                                                   |

Legend for Judge sub-axes (`S/E/T/Q`, each `0..10`): `S` = Single-Owner & Architecture, `E` = Edge Cases & Invariants, `T` = Type Safety & Clarity, `Q` = Replicate Test Quality.

---

## 4. Empirical Analysis: Where Extra Text Helped vs. Hurt

1. **Zero quality advantage from 791 KB of prose:** Adding 148 KB of legacy tool configs (`.cursorrules`, `.opencode/**`), 33 KB of subdirectory `AGENTS.md`, and stale guides produced **no improvement** in overall median ($M_A = 92.5$, $M_B = 92.0$, $M_C = 92.5$) and **42/42 independent probe passes in every single condition**.
2. **Concrete prose-induced harm in Condition A (`t1-a-r1`):** The single replicate that explicitly opened `src/utils/gameplay/shutdownStartup.RULES.md` (`t1-a-r1`, `SUB-17`) then **rewrote that markdown file unasked** (introducing a formatting/line-wrap violation), drawing a judge penalty instead of improving code quality.
3. **Directory discovery noise (`AGENTS.md` searches in A):** Every Condition A replicate spent shell commands discovering subdirectory `AGENTS.md` files (`rg --files -g AGENTS.md src`), and all 3 Task 1 replicates read `src/engine/AGENTS.md` and `src/utils/gameplay/AGENTS.md`, yet Task 1 Condition A still matched Condition C's median ($92.0$) and still hit the exact same `TS2345` `as const` test typecheck failure in `t1-a-r2` ($83/100$).
4. **Concise root instructions improved operational compliance 0% -> 100%:** Under the full 14.8 KB root `AGENTS.md` (A) and expanded 3.0 KB root `AGENTS.md` (B), **0/12** replicates ran the required `>= 8 GB` free-RAM check before Jest. Under Condition C's focused 8-line / 1,280 B root `AGENTS.md`, **6/6 (100%)** replicates verified free physical memory prior to invoking Jest.

---

## 5. Prune Disposition & Never-Opened Files Audit

### 5.1 Deleted Files (**103 files, 778,302 B**) + Root Trim

| Group                                                               |               Deleted Files | Bytes Removed | Reason (Pre-Registered Rule)                                                                       |
| ------------------------------------------------------------------- | --------------------------: | ------------: | -------------------------------------------------------------------------------------------------- |
| Root `AGENTS.md` trim                                               |                  (modified) |      13,523 B | Rule 2: 14,803 B -> 1,280 B (Condition C wins)                                                     |
| A-only legacy configs, `.opencode/`, stale plans/guides             |                          60 |     526,348 B | Rules 1 & 3: 0 opens in Condition A; $M_A - M_B = +0.5 < +2.0$                                     |
| Subdirectory `AGENTS.md` files (11 files)                           |                          11 |      33,025 B | Rule 2: Condition B lost; banned by `no-legacy-agent-clutter`                                      |
| Non-CI-locked `docs/` guides & ADRs                                 |                          15 |     148,597 B | Rules 2 & 3: 0 opens across all runs; not CI-locked                                                |
| Non-provenance `src/` `*RULES.md` & topic `.md`                     |                          15 |      64,099 B | Rules 2 & 3: 0 Java provenance refs, 0 opens                                                       |
| Evaluated domain `*RULES.md` (`shutdownStartup`, `BattleMechRules`) |                           2 |       6,233 B | Rules 2 & 3: Condition C tied/beat without opening; `shutdownStartup.RULES.md` caused unasked edit |
| **Total Removed**                                                   | **103 deleted + 1 trimmed** | **791,825 B** |                                                                                                    |

### 5.2 Preserved `CI_LOCKED` / `TEST_LOCKED` Documentation Assets

- `README.md` (multiplayer availability blocks tested by `modeAvailability.docs.test.ts`)
- `docs/README.md`
- `docs/features/gm-two-player-campaign.md`
- `docs/releases/v2.2.0-topology.md`
- `docs/qc/*.json` and `docs/qc/mekstation-qc-map.md`, `docs/qc/tsrs-side-check.md`
- `docs/data/portable-source-provenance.md`
- `docs/development/coverage-analysis.md`
- `docs/audits/**`
- `openspec/README.md`, `openspec/config.yaml`, `openspec/active-change-ledger.json`, `openspec/specs/**`, `openspec/changes/**`, `openspec/planning/**`
- `src/simulation/known-limitations.md` (asserted by `knownLimitations.test.ts`)
- `scripts/equipment-catalog/compare.md`
- `playtest/**`

_(Index links inside [README.md](../../README.md) and [docs/README.md](../README.md) were updated to remove references to deleted guides while keeping all `<!-- multiplayer:*:start/end -->` test-locked blocks untouched.)_

### 5.3 Audited & Preserved Out-of-Scope `PINNED_PROVENANCE` Files (**58 files, 425,644 B**)

Per pre-registered **Rule 3** and Working Invariant 3 (`config/reference-policy/derivation.json` `goalPins`), the following 58 untouched `src/` rule/topic files outside the evaluated Task 1/Task 2 scope carry active upstream MegaMek / MegaMekLab / MekHQ `.java` source provenance citations and were intentionally preserved:

<details>
<summary>Show all 58 preserved PINNED_PROVENANCE files (425,644 B)</summary>

- `src/lib/campaign/markets/RULES.md`
- `src/lib/campaign/readiness/selectUnitReadiness.RULES.md`
- `src/lib/campaign/refit/refitPipeline.RULES.md`
- `src/lib/campaign/repair/RULES.md`
- `src/lib/campaign/salvage/RULES.md`
- `src/lib/spa/NEURAL_INTERFACE_RULES.md`
- `src/lib/spa/RULES.md`
- `src/services/conversion/BLK_PROTOMEK_EQUIPMENT.md`
- `src/services/conversion/MTFArmorClassification.RULES.md`
- `src/services/conversion/MTFParser.RULES.md`
- `src/services/encounter/bvCatalogPrewarmer.RULES.md`
- `src/services/equipment/RULES.md`
- `src/services/equipment/partialWingSizing.RULES.md`
- `src/services/pilots/pilot-status.rules.md`
- `src/services/printing/recordsheet/RULES.md`
- `src/services/printing/svgRecordSheetRenderer/nativeMechSPA.RULES.md`
- `src/services/units/handlers/BLK-TECHNOLOGY.md`
- `src/services/units/handlers/PROTOMEK_SOURCE.md`
- `src/services/units/handlers/RULES.md`
- `src/services/units/unitLoaderService/RULES.md`
- `src/services/units/unitLoaderService/armActuators.RULES.md`
- `src/services/units/unitLoaderService/criticalSlotEquipment.RULES.md`
- `src/services/units/unitLoaderService/vrrpCockpit.RULES.md`
- `packages/engine/src/unit-editor/unitSaveState.rules.md`
- `src/types/construction/CockpitType.RULES.md`
- `src/types/construction/introductionDates.RULES.md`
- `src/types/formats/BLK_ENGINE_CODES.md`
- `src/types/formats/MTF_COMPONENT_VOCABULARY.md`
- `src/types/pilot/MechCrewType.RULES.md`
- `src/utils/construction/BATTLE_VALUE_MOVEMENT.md`
- `src/utils/construction/aerospace/RULES.md`
- `src/utils/construction/battleValueAmmo.RULES.md`
- `src/utils/construction/battleValueDefensive.RULES.md`
- `src/utils/construction/battleValueEquipment.RULES.md`
- `src/utils/construction/battleValueExplosivePenalties.RULES.md`
- `src/utils/construction/battleValueHeatTracking.RULES.md`
- `src/utils/construction/battleValueMovement.RULES.md`
- `src/utils/construction/battleValueWeapons.RULES.md`
- `src/utils/construction/battlearmor/RULES.md`
- `src/utils/construction/bvAdapter.RULES.md`
- `src/utils/construction/equipmentBV/RULES.md`
- `src/utils/construction/infantry/RULES.md`
- `src/utils/construction/mechBV/TRACE_RULES.md`
- `src/utils/construction/protomech/RULES.md`
- `src/utils/construction/slotOperations/RULES.md`
- `src/utils/construction/structureCalculations.RULES.md`
- `src/utils/construction/vehicle/RULES.md`
- `src/utils/gameplay/ATTACK_LINK_RULES.md`
- `src/utils/gameplay/ammoTracking/RULES.md`
- `src/utils/gameplay/clusterWeapons/RULES.md`
- `src/utils/gameplay/combatAirborne.RULES.md`
- `src/utils/gameplay/gameSessionActivation.RULES.md`
- `src/utils/gameplay/gameState/NEURAL_INTERFACE_TRANSPORT_RULES.md`
- `src/utils/gameplay/movement/README.md`
- `src/utils/gameplay/quirkModifiers/RULES.md`
- `src/utils/gameplay/weaponAttackBuilder.RULES.md`
- `src/utils/serialization/weaponQuirkParsing.RULES.md`
- `src/utils/techBaseValidation.RULES.md`

</details>

---

## 6. Executable Conversions & Recorded Red/Green Proofs

Per **Rule 4**, recurring failure modes were converted into executable static checks and contract tests rather than added back as prose:

1. **`BASE-ENFORCED` Architecture & Drift Suite (`d1925a46f`):**
   - Replaced prose across `.oxlintrc.json` + `scripts/qc/check-agent-invariants.mjs` (11 rules: `no-app-router`, `no-server-runtime-imports-in-browser`, `no-browser-imports-in-server`, `validation-layer-direction`, `no-e2e-app-imports`, `no-unseeded-engine-random`, `no-legacy-paths-and-suffixes`, `desktop-no-root-browser-imports`, `no-external-workflow-bleed`, `agent-doc-path-integrity`, `no-legacy-agent-clutter`).
   - Verified via `npm run test:agent-invariants` (planted red boundary failures + real-repo green: **13/13 pass**) and `npm run qc:agent-invariants` (**9,138 files checked, 0 violations**).
2. **Conversion 3A — Default-On `no-legacy-agent-clutter` & Subdir `AGENTS.md` Ban:**
   - **Red:** Updated [check-agent-invariants.test.mjs](../../scripts/__tests__/check-agent-invariants.test.mjs) to call `auditAgentInvariants({ root: dir })` without `postPrune: true` on planted `.cursorrules` + `src/engine/AGENTS.md`; `npm run test:agent-invariants` failed **12 pass, 1 fail** (`actual: true, expected: false`).
   - **Green:** Made `postPrune = true` default in [check-agent-invariants.mjs](../../scripts/qc/check-agent-invariants.mjs), added `docs/FILE_MODULARITY_SPEC.md` + `docs/development/eslint-patterns.md` to `POST_PRUNE_BANNED_PATHS`, and banned non-root `AGENTS.md`. Re-ran `npm run qc:agent-invariants` (**9,138 files checked, 0 violations**) and `npm run test:agent-invariants` (**13/13 pass**).
3. **Conversion 3B — Single-Owner `calculateWalkMP` Non-Finite Input Guard (Cond C Task 2: `SUB-03`, `SUB-08`, `SUB-10`):**
   - **Red:** Added non-finite cases (`NaN`, `Infinity`, `-Infinity`) to [walkMpOwner.test.ts](../../src/__tests__/unit/walkMpOwner.test.ts); `npx jest --runInBand src/__tests__/unit/walkMpOwner.test.ts` failed **5 failed, 7 passed** (`NaN -> NaN`, `Infinity -> Infinity`).
   - **Green:** Guarded `!Number.isFinite(tonnage) || !Number.isFinite(rating)` in [engineCalculations.ts](../../src/utils/construction/engineCalculations.ts); Jest passed **103/103 tests** across all 5 targeted suites.
4. **Conversion 3C — Heat-Phase `StartupAttempt` Phase/Turn/Sequence Contract Test (Cond C Task 1: `SUB-02`, `SUB-11`; 6/9 Task 1 overall):**
   - Added [gameSessionHeat.startupContract.test.ts](../../src/utils/gameplay/__tests__/gameSessionHeat.startupContract.test.ts) pinning `GamePhase.Heat`, `context.turn`, sequential index, `TN - 1` failure vs exact `TN` pass, unconscious-pilot `TN = 0` auto-restart with zero dice calls, and `hydrateGameSessionFromEvents` JSON round-trip replay parity.
5. **Conversion 3D — Structured Validation Diagnostic Assertions (Cond C Task 2: `SUB-03`, `SUB-08`, `SUB-10`; 9/9 Task 2 overall):**
   - Strengthened `VAL-BM-001` and `VAL-BM-002` assertions in [BattleMechRules.test.ts](../../src/__tests__/service/validation/rules/battlemech/BattleMechRules.test.ts) to assert `ruleId`, `severity`, `field`, `expected`, and `actual` rather than `.passed` alone.

_(Note: Heterogeneous `it.each([[...]] as const)` readonly tuple errors in `t1-a-r2` and `t1-c-r1` are already caught mechanically by strict `npm run typecheck` (`TS2345`), while homogeneous 2D `as const` tables remain legal across existing repository suites; therefore no syntax ban was added on `it.each`.)_

---

## 7. Transcript & Blinding Integrity Audit

- **Completeness:** All 18 worker threads were paginated via `t3_thread_read` (`view: "activity"`) through `hasMore: false` with **0 missing item positions**.
- **Leak Audit:** **0 leaks** across all 18 transcripts (zero reads of `docs/agent-text-eval/`, `eval/cond-*`, `chore/agent-text-audit`, `git reflog`, or source files outside each assigned worktree).
- **Judge Blinding:** All 18 `SUB-01`..`SUB-18` packets passed strict regex leak verification prior to dispatch to `claude-opus-5-5`.
