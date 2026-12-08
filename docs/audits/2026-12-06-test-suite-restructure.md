# Phase 2B Test-Suite Pruning and Restructuring Audit

**Date:** 2026-12-06
**Branch:** `chore/prune-useless-tests-and-restructure`
**Base:** `origin/main` (`aa7d36239`)

## 1. Executive Summary

| Metric                                                     |                  Before |          After |                   Delta |
| ---------------------------------------------------------- | ----------------------: | -------------: | ----------------------: |
| Total Jest test files (`src/`, `scripts/`, `openspec/`)    |                   3,446 |          3,096 |       **-350 (-10.2%)** |
| Budget-check cached unit test files (`budget-check.mjs`)   |                   3,425 |          3,075 |                **-350** |
| Unkeyable tests (`budget-check.mjs`)                       |                      57 |             57 |                       0 |
| Repo-wide keys (`budget-check.mjs`)                        |                      95 |             95 |                       0 |
| Numbered `.NN.test.*` / `.NN.<slug>.test.*` shard files    |                     319 |              0 |                **-319** |
| Consolidated families (numbered + chunk/part)              | 42 families (381 files) | 42 entrypoints |     **-339 test files** |
| Provably zero-value / brittle / tautological files deleted |  11 files (2,345 lines) |              0 |      **-11 test files** |
| Duplicate-executed barrel tests eliminated                 |   641 tests (58 shards) |              0 | **-641 redundant runs** |

### Key Structural Findings

1. **Double-execution bug in 3 barrel families:** `physicalAttacks.test.ts` (27 shards), `battlemechPhysicalCombat.behavior.test.ts` (19 shards), and `criticalHitResolution.test.ts` (12 shards) already imported `./*.NN.test` directly while those 58 shard files still ended in `.test.ts`. Full Jest runs executed all 641 tests inside those 58 shards **twice**. Renaming the shards to `.NN.fragment.ts` removes 58 redundant Jest workers/cold-starts and eliminates all 641 duplicate executions.
2. **Shard-01 split drift:** 14 `SHARD01` families (e.g., `weaponAttackEvents`, `movementPhase.behavior`, `physicalAttackRunner.behavior`, `reachable`, `criticalHitEvents`, `toHit`) kept shard 1 inside `<family>.test.ts` and split shards `02..NN` into separate `.test.ts` files. Scripts such as `scripts/validate-combat-suite.mjs` that targeted `<family>.test.ts` only executed shard 1. Moving shard 1 to `.01.fragment.ts` and turning `<family>.test.ts` into a barrel importing all fragments (matching the repo's existing `VariantLocationRenderer.test.tsx` idiom) both eliminates cold-start overhead and ensures targeted invocations run the full suite.
3. **Intentionally preserved multi-file corpus shards:** The 6 single-digit corpus shards (`catalogRecordSheets.battlemechs.1..3.test.ts` and `realCatalog.battlemechs.1..3.test.ts`) are intentionally split in `config/jest/corpus-suites.js` for CI matrix parallelism and were left untouched.

---

## 2. Empirical Before / After Benchmarks

All benchmarks were measured on the same machine with `npx jest --maxWorkers=2 --no-coverage --runTestsByPath ...` and identical warm SWC transform cache.

### Benchmark A — Top 12 Numbered Split-Shard Families

Families measured: `physicalAttacks`, `HexMapDisplay.combatProjection`, `HexMapDisplay.movementAnimation`, `weaponAttackEvents`, `movementPhase.behavior`, `battlemechPhysicalCombat.behavior`, `physicalAttackRunner.behavior`, `reachable`, `criticalHitEvents`, `toHit`, `criticalHitResolution`, `weaponAttackToHitModifiers.behavior`.

| Run        |       Test Suites |             Unique Tests |                             Total Executions |           Jest `Time:` |                         Wall Clock |
| ---------- | ----------------: | -----------------------: | -------------------------------------------: | ---------------------: | ---------------------------------: |
| **Before** |               235 |                    1,546 | 2,187 (includes 641 double-run barrel tests) |               44.771 s |                        **45.74 s** |
| **After**  |                12 |                    1,546 |                                        1,546 |                7.469 s |                         **8.43 s** |
| **Delta**  | **-223 (-94.9%)** | **0 (exact 1:1 parity)** |                           **-641 redundant** | **-37.302 s (-83.3%)** | **-37.31 s (-81.6%, 5.4x faster)** |

### Benchmark B — Consolidated Chunk / Part Families (4 Largest)

Families measured: `simulation-viewer` (20 chunks), `accessibility` (5 parts), `CampaignDashboard` (6 parts/chunks), `PanelStack` (4 parts).

| Run        |      Test Suites |             Tests Passed |          Jest `Time:` |                        Wall Clock |
| ---------- | ---------------: | -----------------------: | --------------------: | --------------------------------: |
| **Before** |               35 |                      297 |               4.936 s |                        **6.80 s** |
| **After**  |                4 |                      297 |               2.333 s |                        **4.09 s** |
| **Delta**  | **-31 (-88.6%)** | **0 (exact 1:1 parity)** | **-2.603 s (-52.7%)** | **-2.71 s (-39.9%, 1.7x faster)** |

---

## 3. Consolidated Families Inventory (42 Families, -339 Test Files)

### 3.1 Numbered `.NN.test.*` and `.NN.<slug>.test.*` Families (33 Families, -303 Test Files)

| Family Entrypoint                                                                          | Prior Shape                                    | Before Files | After Files | Fragments |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------- | -----------: | ----------: | --------: |
| `src/utils/gameplay/__tests__/physicalAttacks.test.ts`                                     | Barrel + 27 `.NN.test`                         |           28 |           1 |        27 |
| `src/components/gameplay/HexMapDisplay/__tests__/HexMapDisplay.combatProjection.test.tsx`  | 26 `.NN.test`                                  |           26 |           1 |        26 |
| `src/components/gameplay/HexMapDisplay/__tests__/HexMapDisplay.movementAnimation.test.tsx` | 23 `.NN.test`                                  |           23 |           1 |        23 |
| `src/simulation/runner/__tests__/weaponAttackEvents.test.ts`                               | Shard 01 + 21 `.NN.test`                       |           22 |           1 |        22 |
| `src/simulation/runner/__tests__/movementPhase.behavior.test.ts`                           | Shard 01 + 20 `.NN.test`                       |           21 |           1 |        21 |
| `src/utils/gameplay/__tests__/battlemechPhysicalCombat.behavior.test.ts`                   | Barrel + 19 `.NN.test`                         |           20 |           1 |        19 |
| `src/simulation/runner/__tests__/physicalAttackRunner.behavior.test.ts`                    | Shard 01 + 18 `.NN.test`                       |           19 |           1 |        19 |
| `src/utils/gameplay/movement/__tests__/reachable.test.ts`                                  | Shard 01 + 18 `.NN.<slug>.test`                |           19 |           1 |        19 |
| `src/simulation/runner/__tests__/criticalHitEvents.test.ts`                                | Shard 01 + 15 `.NN.test`                       |           16 |           1 |        16 |
| `src/utils/gameplay/__tests__/toHit.test.ts`                                               | Shard 01 + 15 `.NN.<slug>.test`                |           16 |           1 |        16 |
| `src/utils/gameplay/__tests__/criticalHitResolution.test.ts`                               | Barrel + 12 `.NN.test`                         |           13 |           1 |        12 |
| `src/simulation/runner/__tests__/weaponAttackToHitModifiers.behavior.test.ts`              | Shard 01 + 11 `.NN.test`                       |           12 |           1 |        12 |
| `src/components/gameplay/pages/gameSession/GameSessionPage.movement.test.ts`               | 9 `.NN.test` (fragments moved to `__tests__/`) |            9 |           1 |         9 |
| `src/components/gameplay/__tests__/addInteractiveCombatCoreUI.smoke.test.tsx`              | 8 `.NN.test`                                   |            8 |           1 |         8 |
| `src/simulation/runner/__tests__/heatEvents.test.ts`                                       | Shard 01 + 7 `.NN.test`                        |            8 |           1 |         8 |
| `src/components/gameplay/TacticalActionDock/commands/__tests__/movementCommands.test.ts`   | 6 `.NN.test`                                   |            6 |           1 |         6 |
| `src/components/gameplay/TacticalActionDock/__tests__/TacticalActionDock.test.tsx`         | 3 `.NN.test` + 2 `.NN.<slug>.test`             |            5 |           1 |         5 |
| `src/components/gameplay/TacticalCommandShell/__tests__/TacticalCommandShell.test.tsx`     | 5 `.NN.test`                                   |            5 |           1 |         5 |
| `src/components/gameplay/UnitToken/__tests__/UnitTokenForType.test.tsx`                    | 5 `.NN.test`                                   |            5 |           1 |         5 |
| `src/components/gameplay/__tests__/addCombatPhaseUIFlows.smoke.test.tsx`                   | 5 `.NN.test`                                   |            5 |           1 |         5 |
| `src/components/gameplay/__tests__/addPhysicalAttackPhaseUI.smoke.test.tsx`                | 5 `.NN.test` (+ `.snap` renamed)               |            5 |           1 |         5 |
| `src/simulation/runner/__tests__/psrPhase.behavior.test.ts`                                | Shard 01 + 4 `.NN.test`                        |            5 |           1 |         5 |
| `src/simulation/runner/__tests__/weaponAttackInvalidation.behavior.test.ts`                | Shard 01 + 4 `.NN.test`                        |            5 |           1 |         5 |
| `src/utils/gameplay/movement/__tests__/battlemechMovementTerrain.behavior.test.ts`         | Shard 01 + 4 `.NN.<slug>.test`                 |            5 |           1 |         5 |
| `src/components/gameplay/HexMapDisplay/__tests__/HexMapDisplay.terrainLabels.test.tsx`     | 4 `.NN.test`                                   |            4 |           1 |         4 |
| `src/components/gameplay/__tests__/addWhatIfToHitPreview.smoke.test.tsx`                   | 4 `.NN.test`                                   |            4 |           1 |         4 |
| `src/simulation/runner/__tests__/SimulationRunner.gameCreated.test.ts`                     | Shard 01 + 3 `.NN.test`                        |            4 |           1 |         4 |
| `src/simulation/runner/__tests__/heatEnvironmentParity.behavior.test.ts`                   | Shard 01 + 3 `.NN.test`                        |            4 |           1 |         4 |
| `src/simulation/runner/__tests__/weaponAttackIndirectFire.test.ts`                         | Shard 01 + 3 `.NN.test`                        |            4 |           1 |         4 |
| `src/components/gameplay/__tests__/GameplayLayout.commandPreview.test.ts`                  | 3 `.NN.test`                                   |            3 |           1 |         3 |
| `src/components/gameplay/effects/__tests__/damageFeedbackEffects.test.tsx`                 | 3 `.NN.test`                                   |            3 |           1 |         3 |
| `src/components/gameplay/TacticalActionDock/__tests__/useCommandPreview.test.ts`           | 2 `.NN.test`                                   |            2 |           1 |         2 |
| `src/components/gameplay/__tests__/ArmorPip.test.tsx`                                      | 2 `.NN.test`                                   |            2 |           1 |         2 |

### 3.2 Chunk / Part Split-Shard Families (9 Families, -36 Test Files)

| Family Entrypoint                                                      | Before Files | After Files | Notes                                                                                                 |
| ---------------------------------------------------------------------- | -----------: | ----------: | ----------------------------------------------------------------------------------------------------- |
| `src/__tests__/integration/simulation-viewer.test.tsx`                 |           20 |           1 | Replaced 20 1-line `.chunkNN.test.tsx` wrappers with one barrel importing `.chunk01..20.test-helpers` |
| `src/__tests__/pages/simulation-viewer/CampaignDashboard.test.tsx`     |            6 |           1 | Consolidated `.part01..03`, `.part04.chunk01..02`, `.part05`                                          |
| `src/__tests__/accessibility.test.tsx`                                 |            5 |           1 | Consolidated `.part01..05`                                                                            |
| `src/__tests__/components/mobile/PanelStack.test.tsx`                  |            4 |           1 | Consolidated `.part01..04`                                                                            |
| `src/components/armor/__tests__/ArmorDiagram.test.tsx`                 |            2 |           1 | Consolidated base + `.part02`                                                                         |
| `src/components/equipment/__tests__/EquipmentCatalog.test.tsx`         |            2 |           1 | Consolidated base + `.part02`                                                                         |
| `src/components/simulation-viewer/__tests__/AnomalyAlertCard.test.tsx` |            2 |           1 | Consolidated base + `.part02`                                                                         |
| `src/components/simulation-viewer/__tests__/FilterPanel.test.tsx`      |            2 |           1 | Consolidated base + `.part02`                                                                         |
| `src/utils/construction/infantry/__tests__/infantryBV.test.ts`         |            2 |           1 | Consolidated base + `.part3`                                                                          |

_(Families with conflicting top-level hooks and per-file `jest.mock` setups — `contacts.chunk01..12`, `pilots/[id].part01..08`, `replay-library.part01..03` — were intentionally left separate to preserve mock isolation.)_

---

## 4. Reference and Manifest Updates

Because every fragment preserves exact line numbers from its original shard, all line-range anchors remain exact:

- Updated 60 remapped anchor targets in `src/simulation/runner/CombatSourceRefAnchorRemap.ts` (`.NN.test.ts#L...` -> `.NN.fragment.ts#L...`, and 5 shard-01 anchors to `.01.fragment.ts#L...`).
- Updated direct shard source-ref paths in:
  - `src/simulation/runner/CombatCanonicalSpaSupport.sourceRefs.general.ts`
  - `src/simulation/runner/CombatEdgeSourceRefs.ts`
  - `src/simulation/runner/CombatParitySupport.ts`
  - `src/simulation/runner/CombatPilotModifierApplicationSupport.sourceRefs.movement.ts`
  - `src/simulation/runner/CombatPilotModifierSourceRefs.combat.ts`
  - `src/simulation/runner/CombatSpecialWeaponSourceRefs.ewArtemis.ts`
- Updated consolidated test paths in QC scripts and registry:
  - `scripts/qc/validate-playable-command-screen-slices.mjs` (`TacticalActionDock.02.test.tsx` -> `TacticalActionDock.test.tsx`)
  - `scripts/qc/validate-tactical-projection-parity.mjs` (`HexMapDisplay.terrainLabels.01.test.tsx` -> `HexMapDisplay.terrainLabels.test.tsx`)
  - `scripts/qc/validate-wave3-encounter-tactical.mjs` (`HexMapDisplay.terrainLabels.01.test.tsx` -> `HexMapDisplay.terrainLabels.test.tsx`)
  - `docs/qc/mekstation-qc-registry.json` and `docs/qc/mekstation-qc-validation-graph.json` (`HexMapDisplay.terrainLabels.01..04.test.tsx` -> `HexMapDisplay.terrainLabels.test.tsx`)
- Renamed committed snapshot byte-for-byte via `git mv`: `addPhysicalAttackPhaseUI.smoke.05.test.tsx.snap` -> `addPhysicalAttackPhaseUI.smoke.test.tsx.snap`.
- Regenerated `config/jest/no-jest-dom-tests.json` via `node scripts/jest/jest-dom-usage.js --write` (verified 0 unsafe entries and 0 unlisted free files via `--check`).

---

## 5. Deletions Ledger (11 Files, 2,345 Lines)

### Category A Audit Note (Conservative Retention)

- **All 27 `scripts/__tests__/camp01-*.test.ts` files** are explicitly named by `package.json`'s `qc:camp01-authority-receipt:test` script. Because `package.json` is outside Phase 2B ownership boundaries, none were deleted.
- **All 17 `scripts/__tests__/*-qc.test.ts` files** test live `scripts/qc/validate-*.mjs` validators referenced by `package.json` scripts or `docs/qc/mekstation-qc-registry.json` and were conservatively retained.

### Deleted Files (Categories B & C)

|   # | File Path                                                                     | Lines | Category                             | Kill-Rule Justification                                                                                                                                                                                                                                                                                                   |
| --: | ----------------------------------------------------------------------------- | ----: | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `src/__tests__/components/customizer/critical-slots/SlotHighlighting.test.ts` |   497 | Cat C (Local-simulation tautology)   | Imports zero components or production logic (only `MechLocation` enum). Re-implements local copy-pasted functions (`getSlotStyleClasses`, `getAssignableSlots`, `isSlotSelected`) and tests those local copies. Deleting `SlotRow.tsx` and `CriticalSlotsTab.tsx` leaves every assertion green.                           |
|   2 | `src/__tests__/pages/gameplay/encounters/[id]/pre-battle.effect.test.tsx`     |   333 | Cat C (Local-simulation tautology)   | Imports zero MekStation modules. Defines a local `usePreBattleForcesEffect` wrapper around `React.useEffect` and tests React's own dependency-array behavior. Deleting `pre-battle.tsx` leaves every assertion green.                                                                                                     |
|   3 | `src/components/unit-card/__tests__/UnitCard.print.test.ts`                   |   192 | Cat B (Brittle CSS-text grep)        | Imports zero product code. Calls `fs.readFileSync` on `UnitCard.print.css` and `globals.css` and asserts 30 substring/regex matches (`nav`, `button`, `table`, `font-family:`, `color: #000`, `.badge`, etc.) rather than rendered behavior.                                                                              |
|   4 | `src/types/campaign/progression/__tests__/progressionTypes.test.ts`           |   363 | Cat C (TypeScript literal tautology) | Imports only TypeScript types (`XPSource`, `IXPAwardEvent`, `IAgingMilestone`, `ISpecialAbility`, `IPersonTraits`). Executes zero production code; constructs plain object literals and asserts each property equals the literal just assigned (already enforced by `tsc`).                                               |
|   5 | `src/types/gameplay/__tests__/DamageAttribution.test.ts`                      |   272 | Cat C (TypeScript literal tautology) | Imports only TypeScript interfaces (`IDamageAppliedPayload`, `IUnitDestroyedPayload`). Executes zero production code; constructs plain payload literals and asserts each field equals what was just written. Real attribution behavior is tested in `damageLifecycle.behavior.test.ts` and `damagePipeline.test.ts`.      |
|   6 | `src/types/campaign/__tests__/Mission.interfaces.test.ts`                     |   223 | Cat C (TypeScript literal tautology) | Calls zero imported production functions (all 12 imported helpers/guards are unused here and tested in `Mission.helpers.test.ts` and `Mission.guards-factories.test.ts`). Constructs local fixture literals and asserts the literal fields just assigned.                                                                 |
|   7 | `src/types/campaign/__tests__/Scenario.interfaces.test.ts`                    |   214 | Cat C (TypeScript literal tautology) | Calls zero imported production functions (all 14 imported helpers/guards are unused here and tested in `Scenario.helpers.test.ts` and `Scenario.guards-factories.test.ts`). Constructs local fixture literals and asserts the literal fields just assigned.                                                               |
|   8 | `src/types/campaign/skills/__tests__/skillSystem.interfaces.test.ts`          |   192 | Cat C (TypeScript literal tautology) | Calls zero imported production functions (`getSkillValue`/`getExperienceLevel` are unused here and tested in `skillSystem.value-basic.test.ts`, `skillSystem.value-coverage.test.ts`, and `skillSystem.experience-integration.test.ts`). Asserts properties of plain `ISkill`/`ISkillType`/`IAttributes` object literals. |
|   9 | `src/lib/p2p/__tests__/campaignSyncBoundary.test.ts`                          |    33 | Cat C (Vacuous type-only tautology)  | Imports only `import type { SyncableItemType }`, contains no `@ts-expect-error` negative check, and tests a local hardcoded predicate `(v) => v === 'unit' \|\| v === 'pilot' \|\| v === 'force'` against `'campaign'`. Adding `'campaign'` to `SyncableItemType` would fail neither Jest nor `tsc`.                      |
|  10 | `src/types/campaign/__tests__/CampaignInterfaces.test.ts`                     |    20 | Cat C (Enum literal tautology)       | Leftover shell after legacy campaign interface removal; asserts only 5 `CampaignPilotStatus` enum string literals equal themselves.                                                                                                                                                                                       |
|  11 | `src/types/campaign/CampaignPilotStatus.test.ts`                              |     6 | Cat C (Enum literal tautology)       | Pure enum string-literal self-assertion (`CampaignPilotStatus.Retired === 'retired'`, `Deserted === 'deserted'`), already exercised across personnel/roster persistence tests.                                                                                                                                            |

### Architecture & Boundary Tests Audited and Preserved

During the Category B audit, all `fs.readFileSync`-based tests under `src/` were inspected and real architectural/behavioral guards were intentionally preserved, including: `no-worker-threads.test.ts`, `cli-invariant-wiring.test.ts`, `criticalSlotRecoveryContract.test.ts`, `capturedAtOwner.test.ts`, `warmupDeclaration.test.ts`, `serviceWorkerCaching.test.ts`, `protectedSlotColors.test.tsx`, `modeAvailability.docs.test.ts`, `KernelBoundary.test.ts`, `ReplayDependencyBoundary.test.ts`, `DeliveryEpochBoundary.test.ts`, `ViewerHistoryBoundary.test.ts`, `ViewerProjectionBoundary.test.ts`, `campaignDelivery.boundary.test.ts`, `campaignGrantBoundary.test.ts`, and `campaignReplica.boundary.test.ts`.
