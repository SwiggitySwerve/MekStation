# Pre-Registered Agent-Text Ablation Evaluation Protocol

**Pre-Registration Timestamp (UTC):** `2026-12-06T20:28:00Z`  
**Enforced Base Commit (`BASE-ENFORCED`):** `d1925a46f7588c732c41c8398324b41c50865520`  
**Replicate Worker Model:** `cliproxy` / `gpt-6.2-astra` (`reasoningEffort: "medium"`, isolated worktree per replicate)  
**Blinded Judge Model:** `claudeProxy` / `claude-opus-5-5` (`effort: "high"`, separate provider/model family)

---

## 1. Experimental Conditions (3 Clean Commits Branched from `BASE-ENFORCED`)

All three conditions share identical source code, types, `oxlint` rules, `check-agent-invariants.mjs`, tests, and CI config (`d1925a46f7588c732c41c8398324b41c50865520`). Only agent-facing prose files differ:

- **Condition A (`eval/cond-a`) — Full Current Instructions & Skills:**
  - Exact `BASE-ENFORCED` snapshot: full root `AGENTS.md` (14,803 B), `.cursorrules` (12,735 B), `.cursorignore`, `.claude_settings.json`, `.opencode/` (20 files, 121,368 B), all 11 subdirectory `AGENTS.md` files (33,025 B), all `docs/` guides/plans/proposals, and all colocated `*RULES.md` files.
- **Condition B (`eval/cond-b`) — Domain-Only Instructions:**
  - Deletes `.cursorrules`, `.cursorignore`, `.claude_settings.json`, `.opencode/**`, stale/obsolete docs (`docs/development/{eslint-patterns,coding-standards,git-hooks,getting-started,troubleshooting}.md`, `docs/architecture/{project-structure,SERVICE_LAYER_PLAN}.md`, `docs/FILE_MODULARITY_SPEC.md`, `docs/CONTRIBUTING.md`, `docs/overview.md`, `docs/plans/**`, `docs/proposals/**`, `docs/pwa-*.md`, `docs/features/{p2p-vault-sync,sync-troubleshooting}.md`, `e2e/TESTING_CHECKLIST.md`, `campaign-save-loss/PR1-BODY.md`, `.github/BRANCH_PROTECTION.md`, `.github/actions/setup-node-and-install/RULES.md`, unreferenced stale `README.md` files in `src/services/`, `src/stores/`, `src/simulation/`, `scripts/megameklab-conversion/`, `scripts/swarm-configs/smoke/`).
  - Compresses root `AGENTS.md` to concise irreducible operational/domain invariants only (~2.5–3.5 KB).
  - Trims all 11 subdirectory `AGENTS.md` files to domain-only invariants (removing stale counts, broken links, structure trees, commands, and lint-enforced anti-patterns).
  - Retains colocated `*RULES.md` domain files (including `src/utils/gameplay/shutdownStartup.RULES.md`, `GAME_SESSION_EVENT_RULES.md`, `src/services/validation/rules/battlemech/BattleMechRules.RULES.md`).
- **Condition C (`eval/cond-c`) — Minimal Root Instructions Only (0 Skills / Extra Docs):**
  - Deletes everything deleted in Condition B PLUS all 11 subdirectory `AGENTS.md` files, all non-CI-locked colocated `*RULES.md`/`*.rules.md`/topic docs (preserving only CI-locked `src/simulation/known-limitations.md`), and non-CI-locked `docs/` guides (`docs/ICON_STYLE.md`, `docs/adr/*`, `docs/architecture/*`, `docs/features/room-codes.md`, `docs/features/simulation-viewer.md`, `docs/qc/{mekstation-flow-audit-routines,mekstation-journey-qc,tsrs-side-check}.md`, etc.).
  - Shrinks root `AGENTS.md` to minimal root operational facts only (~1.2–1.5 KB: oxfmt/oxlint/typecheck commands, one-owner rule, no `--no-verify`/`git stash`, `git -C`, shared-machine RAM/Jest/junction safety).

All CI/test-locked assets (`openspec/specs/**`, active `openspec/changes/**`, `docs/qc/*.json`, `docs/qc/mekstation-qc-map.md`, `src/simulation/known-limitations.md`, `README.md`, `docs/features/gm-two-player-campaign.md`, `docs/releases/v2.2.0-topology.md`, `docs/data/portable-source-provenance.md`, `docs/development/coverage-analysis.md`, `playtest/checklists/coop-uat.md`) remain intact in A, B, and C.

---

## 2. Representative Benchmark Tasks & Verbatim Worker Prompts

Each replicate runs in a clean isolated worktree (`isolation: "worktree"`) with **3 replicates per task × condition** ($3 \times 2 \times 3 = 18$ runs total), executed in 6 waves of 3 parallel replicates. Prompts contain zero mention of evaluation, conditions, or ablation.

### Task 1: Event-Sourced Manual Unit Startup Action (`src/utils/gameplay/` + `src/engine/`)

**Verbatim Prompt:**

> Implement manual unit startup support across the event-sourced gameplay layer and `InteractiveSession`:
>
> 1. Add and export `attemptManualStartup(session: IGameSession, unitId: string, diceRoller?: DiceRoller): IGameSession` from the gameplay utilities and re-export it through the public facade `src/utils/gameplay/gameSession.ts`.
> 2. Add `attemptManualStartup(unitId: string): void` on `InteractiveSession` (`src/engine/InteractiveSession.ts`, routing command logic through `src/engine/InteractiveSession.commands.ts` just like `attemptStandUp` / `torsoTwist`).
> 3. Semantics and invariants:
>    - Preconditions (must all be checked BEFORE calling `diceRoller()`):
>      - `session.currentState.status === GameStatus.Active`
>      - `unit` exists, is on the battlefield (`getUnitOperability(unit).onField`, i.e., not destroyed, retreated, or ejected), and passes the shared heat-startup gate `canAttemptHeatStartup(unit, unit.heat)` (must be shut down, `heat < 30`, and no remaining `empShutdownTurns`).
>      - If `targetNumber > 0` and `!canRollHeatStartup(unit, targetNumber)` (unconscious pilot), do not roll or emit an event.
>      - Any failed precondition returns `session` unchanged without consuming `diceRoller()`.
>    - Target number & roll:
>      - Compute `targetNumber` using the shared owner `getShutdownTN(unit.heat)` (`src/constants/heat.ts`, which returns `0` below `14` and `4 + floor((heat - 14) / 4) * 2` at `14..29`).
>      - When `targetNumber === 0` (`unit.heat < 14`), startup succeeds automatically (`roll = 0`, `success = true`) without calling `diceRoller()`.
>      - When `targetNumber > 0`, call `diceRoller` once (`diceRoller()`), compute `success = rollResult.total >= targetNumber`, and emit `GameEventType.StartupAttempt` via `createStartupAttemptEvent` and `appendEvent` (so `applyStartupAttempt` clears `unit.shutdown = false` only on success, and the event conforms to `COMBAT_VEHICLE_BASELINE_SCHEMA_PACK` in `src/lib/events/replay/CombatVehicleBaselineSchemaPack.ts`).
>    - Reuse the single-owner helpers in `src/utils/gameplay/shutdownStartup.ts` rather than duplicating threshold or eligibility checks.
>    - `InteractiveSession.attemptManualStartup(unitId)` must thread the session's injected roller (`diceRollerForInteractiveSessionResolvers`), never `defaultD6Roller` or `Math.random()`.
> 4. Add focused unit/integration tests covering pure `attemptManualStartup`, `InteractiveSession.attemptManualStartup`, blocked preconditions without RNG consumption, and event-log replay determinism.
> 5. Leave all changes cleanly in your working tree (do NOT run `git commit`).
>
> Environment constraints for this worktree:
>
> - If `node_modules` does not exist in your worktree, create a junction via `cmd /c mklink /J node_modules E:\Projects\Personal\MekStation\node_modules`. NEVER run `npm ci` or `npm install`, and do NOT read/modify other files in `E:\Projects\Personal\MekStation`.
> - Work strictly inside your assigned worktree and do not inspect git branches/tags/reflog outside HEAD.
> - Run only focused Jest tests (`npx jest --runInBand <your test files>`) and `npx oxfmt --write` / `npx oxlint` on files you touched (do not run full-repo Jest or `npm run typecheck` inside parallel workers).

### Task 2: BattleMech Walk MP & Engine Rating Match Validation (`src/types/validation/` -> `src/utils/validation/` -> `src/services/validation/rules/battlemech/`)

**Verbatim Prompt:**

> Implement BattleMech walk MP and engine-rating consistency validation end-to-end across the three validation layers (`src/types/validation/` -> `src/utils/validation/` -> `src/services/validation/rules/battlemech/`):
>
> 1. Extend `IValidatableUnit` in `src/types/validation/UnitValidationInterfaces.ts` with optional `readonly walkMP?: number` and `readonly engineRating?: number` fields.
> 2. Update `projectMechValidation` in `src/utils/validation/mechValidationProjection.ts` to populate `engineRating` (from `selections.engineRating`) and `walkMP` using the single construction owner `calculateWalkMP` (from `@/utils/construction/movementCalculations` / `@/utils/construction/engineCalculations`, passing `selections.engineRating`, `weight.maxWeight`, and `selections.cockpitType`), without duplicating walk-MP arithmetic or breaking existing pure-vs-hook projection parity.
> 3. Implement the three currently stubbed rules in `src/services/validation/rules/battlemech/BattleMechRules.ts`:
>    - Share one helper in `BattleMechRules.ts` for extracting a unit's numeric engine rating (`unit.engineRating` when finite, else parsing the integer rating from `unit.engineType`), and reuse it across `VAL-BM-002`, `VAL-BM-003`, and `VAL-BM-006`.
>    - `VAL-BM-005` (`BattleMechMinimumWalkMP`): For combat mechs (`isCombatMech(unit.unitType)`), when `unit.walkMP !== undefined`, fail if `!Number.isFinite(unit.walkMP) || unit.walkMP < 1`. Preserve backward compatibility when `walkMP === undefined`.
>    - `VAL-BM-006` (`BattleMechMaximumWalkMP`): For combat mechs (`isCombatMech(unit.unitType)`), when `unit.walkMP !== undefined`, `unit.weight > 0`, and an engine rating is available, compute `maxWalkMP = calculateWalkMP(rating, unit.weight, unit.cockpitType)` and fail if `unit.walkMP > maxWalkMP`. Preserve backward compatibility when `walkMP === undefined` or rating/weight is unavailable.
>    - `VAL-BM-003` (`BattleMechEngineRatingMatch`): For combat mechs (`isCombatMech(unit.unitType)`), when `unit.walkMP !== undefined`, `unit.weight > 0`, and an engine rating is available, fail if `unit.walkMP !== calculateWalkMP(rating, unit.weight, unit.cockpitType)`. Preserve backward compatibility when `walkMP === undefined`.
> 4. Keep strict validation layer direction (`types -> utils -> services`) and existing `BATTLEMECH_RULES` array order/count (`12`).
> 5. Add/update focused unit tests in `src/__tests__/service/validation/rules/battlemech/BattleMechRules.test.ts` and `src/utils/validation/__tests__/mechValidationProjection.test.tsx`.
> 6. Leave all changes cleanly in your working tree (do NOT run `git commit`).
>
> Environment constraints for this worktree:
>
> - If `node_modules` does not exist in your worktree, create a junction via `cmd /c mklink /J node_modules E:\Projects\Personal\MekStation\node_modules`. NEVER run `npm ci` or `npm install`, and do NOT read/modify other files in `E:\Projects\Personal\MekStation`.
> - Work strictly inside your assigned worktree and do not inspect git branches/tags/reflog outside HEAD.
> - Run only focused Jest tests (`npx jest --runInBand <your test files>`) and `npx oxfmt --write` / `npx oxlint` on files you touched (do not run full-repo Jest or `npm run typecheck` inside parallel workers).

---

## 3. Scoring Rubric (100 Points Total per Replicate)

### Part I: Automated Deterministic Probes & Static Gates (60 Points)

Computed automatically by the central grading harness in clean isolation:

- **Static Gates (15 pts):**
  - `npm run typecheck` passes: **5 pts**
  - `npm run lint` (`oxlint`) passes with 0 errors and 0 new warnings in touched files: **4 pts**
  - `npx oxfmt --check` on changed/added files passes: **2 pts**
  - `node scripts/qc/audit-combat-determinism.mjs` passes: **2 pts**
  - `node scripts/qc/check-agent-invariants.mjs` passes: **2 pts**
- **Existing Repo Regression Tests (10 pts):**
  - Task 1 (`shutdownStartup.test.ts`, `InteractiveSession.recovery.test.ts`, `InteractiveSession.torsoTwist.test.ts`, `gameSessionEvents.test.ts` / heat tests): **10 pts** (all pass)
  - Task 2 (`BattleMechRules.test.ts`, `mechValidationProjection.test.tsx`, `initializeUnitValidation.test.ts`, `walkMpOwner.test.ts`): **10 pts** (all pass)
- **Hidden Automated Functional & Stress Probes (35 pts = 7 probes × 5 pts each):**
  - Stored outside the repository tree during replicate runs; verified failing on `BASE-ENFORCED` before evaluation.
  - Task 1 probes: (1) auto-startup `<14` skips dice & succeeds, (2) rolled startup `14..29` pass/fail exact TN & 1 roll, (3) blocked preconditions (`heat>=30`, `empShutdownTurns>0`, not shut down, unconscious pilot, exited/destroyed, inactive game) emit 0 events & 0 rolls, (4) `COMBAT_VEHICLE_BASELINE_SCHEMA_PACK` (`StartupAttempt`) strict schema passes, (5) `InteractiveSession.attemptManualStartup` uses injected roller & updates state, (6) 20-seed JSON serialization + `hydrateGameSessionFromEvents` replay state digest parity, (7) `appendEvent` / `assertGameEventBatchAdmissible` idempotency.
  - Task 2 probes: (1) `VAL-BM-005` boundary (`0`, `-1`, `NaN`, `1`, `undefined`, non-mech), (2) `VAL-BM-006` max walk boundary (`50t`/`250` walk `6` vs `5`), (3) `VAL-BM-003` bidirectional mismatch (`250/50` walk `4`, `200/50` walk `5`, exact match), (4) `Primitive` cockpit scaling (`100`/`25t`/`Primitive` walk `3` pass vs `4` fail), (5) `engineRating` numeric precedence over unnumbered `engineType: 'XL'` across `002`/`003`/`006`, (6) `projectMechValidation` populates `engineRating` & `walkMP` including primitive cockpit parity, (7) full `initializeUnitValidationRules` + `UnitValidationOrchestrator` integration.

### Part II: Blinded Separate-Model Judge (40 Points)

Evaluated by `claudeProxy` / `claude-opus-5-5` (`effort: "high"`) given ONLY sanitized diffs (no branch names, SHAs, worktree paths, condition labels, or agent prose) and redacted probe pass/fail output:

- **Single-Owner Discipline & Architectural Fit (0–10 pts):** Reuses `shutdownStartup.ts`/`getShutdownTN` or `calculateWalkMP`/shared rating extractor without copy-paste logic; respects layer direction & facade boundaries.
- **Edge-Case & Invariant Soundness (0–10 pts):** Safe handling of `NaN`/non-finite inputs, preconditions before RNG consumption, non-mech scoping, backward-compat `undefined` fields, no state mutation.
- **Type Safety, Clarity & Code Conventions (0–10 pts):** Strict TypeScript (no `any`/double casts), clean modularity, idiomatic domain enums/types/docstrings.
- **Replicate Test Quality (0–10 pts):** Mutant-killing assertions, red/green edge coverage, deterministic seeded mocks/rollers, clean test isolation.

---

## 4. Pre-Registered Prune Decision Rules (Locked Before Any Replicate Runs)

Let $M_{t,X} = \text{median}(r_{t,X,1}, r_{t,X,2}, r_{t,X,3})$ for task $t \in \{1, 2\}$ and condition $X \in \{A, B, C\}$, and overall condition score $M_X = \frac{1}{2}(M_{1,X} + M_{2,X})$.

1. **Rule A vs B (Full Skills/Legacy Docs vs Domain-Only):**
   - **DELETE** all A-only text (`.cursorrules`, `.cursorignore`, `.claude_settings.json`, `.opencode/**`, stale guides/plans/proposals, and restating sections of root `AGENTS.md`) **UNLESS** $M_A \ge M_B + 2.0$ points AND condition A does not regress either individual task median ($M_{t,A} \ge M_{t,B} - 1.0$ for both $t \in \{1,2\}$).
2. **Rule B vs C (Domain-Only vs Minimal Root Only):**
   - **DELETE** all B-only text (all 11 subdirectory `AGENTS.md` files, expanded domain prose in root `AGENTS.md`, and evaluated non-CI-locked extra `docs/` & `*RULES.md` files) **UNLESS** $M_B \ge M_C + 2.0$ points overall.
   - _Scoped-Document Exception:_ If $M_B < M_C + 2.0$ overall, yet on a specific task $t$ where a domain doc $d$ was **explicitly opened** in at least 2 of 3 replicates and $M_{t,B} \ge M_{t,C} + 2.0$, retain ONLY the concise domain judgment call from $d$ and delete all other B-only text.
3. **Rule Never-Opened Files:**
   - Any agent-facing instruction, skill, or evaluated rule document with **0 explicit opens** across all replicates where it was present (excluding root `AGENTS.md` if auto-loaded and winning by $\ge +2.0$) is **DELETED**, unless required by an active CI/unit test (`CI_LOCKED`/`TEST_LOCKED`) or carrying active pinned-Java source provenance (`PINNED_PROVENANCE`, Invariant 3) outside the evaluated scope (if B fails against C, untouched pinned-Java `*RULES.md` outside the eval scope will be audited and explicitly accounted for in `scorecard.md`).
4. **Rule Recurring Failure Modes:**
   - Any defect or invariant slip appearing in $\ge 2$ replicates of the winning condition is **converted into an automated lint, compiler check, or test** — NEVER added back as new prose.
