# Offline formal verification models

These optional bounded TLA-ts design models extend the [combat reconnect models](combat-reconnect/README.md) across campaign persistence, solo settlement, customizer edit history, concurrent multiplayer orders, combat volley closure and campaign market reconciliation. The application, Jest and CI do not load the external checker.

## Model families

`check-models.mjs` combines all ten models: the four combat reconnect models (23 cases) documented in [combat-reconnect/README.md](combat-reconnect/README.md) plus the six families below (41 cases), for **64 cases total** (12 passing designs and 52 intentional safety or liveness counterexamples). State counts, action paths and witness end-states are pinned for `tla@0.0.22` with `workers: 1`.

| Model                                | Domain & question                                                                                                                                                                      | Passing states | Controls | Specs                                                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: | -------: | ---------------------------------------------------------------------------------------------------------------------------- |
| `models/campaign-write.tla.ts.txt`   | Does reload adoption preserve a newer local edit, protect a competing writer, respect revision checks on retry and resolve a lost discard-time flush?                                  |             17 |        6 | [Campaign persistence](../../openspec/specs/campaign-persistence/spec.md)                                                    |
| `models/solo-settlement.tla.ts.txt`  | Do campaign, pilot and receipt writes commit atomically in SQLite, settle at most once and return the original receipt version even after a later battle?                              |             12 |        5 | [Campaign combat loop](../../openspec/specs/campaign-combat-loop/spec.md)                                                    |
| `models/edit-history.tla.ts.txt`     | Does a delayed library save response attach to the submitted draft across undo, redo and branching without mis-marking dirty state or dropping a server failure?                       |             20 |        5 | [Customizer edit recovery](../../openspec/specs/customizer-edit-recovery/spec.md)                                            |
| `models/competing-orders.tla.ts.txt` | When two seats submit at cursor 0, does the server commit one, acknowledge the winner's retry on reconnect, refuse an outdated replan and accept a fresh replan on the updated cursor? |             37 |        7 | [Multiplayer server](../../openspec/specs/multiplayer-server/spec.md)                                                        |
| `models/volley.tla.ts.txt`           | Once all actors lock or eject and damage resolves, does the volley stay closed across pilot wake-up and event replay without reopening a late activation?                              |             24 |        5 | [Game engine orchestration](../../openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md)     |
| `models/market-ledger.tla.ts.txt`    | Do purchases and a deferred legacy contract queue reconcile balance and stock without double-charging, overdrafting or paying a duplicated queue entry twice?                          |             14 |        7 | [Markets system](../../openspec/specs/markets-system/spec.md), [Contract types](../../openspec/specs/contract-types/spec.md) |

## Cases in `cases.mjs` (41 cases)

Each mutation in `cases.mjs` must match its source fragment exactly once (`replaceOnce`).

| Family             | Case                      | Expected violation / outcome                                                                                               | States |
| ------------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -----: |
| `campaign-write`   | `campaign-write`          | Passes (`preserveEdit`, `protectOtherWriter`, `respectRevision`, `savedMatchesRow`, `resolved`)                            |     17 |
|                    | `flush-skips-edit`        | Safety: `preserveEdit`                                                                                                     |     12 |
|                    | `flush-wrong-writer`      | Safety: `protectOtherWriter`                                                                                               |      9 |
|                    | `flush-false-success`     | Safety: `savedMatchesRow`                                                                                                  |     11 |
|                    | `flush-stuck`             | Liveness: `resolved`                                                                                                       |     16 |
|                    | `flush-race`              | Safety: `respectRevision`                                                                                                  |     15 |
|                    | `campaign-write-unfair`   | Liveness: `resolved` (without fair `retry`)                                                                                |     17 |
| `solo-settlement`  | `solo-settlement`         | Passes (`atomic`, `once`, `originalReceipt`, `confirmed`)                                                                  |     12 |
|                    | `partial-rollback`        | Safety: `atomic`                                                                                                           |      3 |
|                    | `settle-twice`            | Safety: `once`                                                                                                             |     13 |
|                    | `latest-receipt`          | Safety: `originalReceipt`                                                                                                  |     13 |
|                    | `lost-reply-stalls`       | Liveness: `confirmed`                                                                                                      |     12 |
|                    | `solo-settlement-unfair`  | Liveness: `confirmed` (without fair `submit`)                                                                              |     12 |
| `edit-history`     | `edit-history`            | Passes (`receiptNamesSubmission`, `exactDirty`, `redoFollowsBranch`, `answered`)                                           |     20 |
|                    | `history-save-current`    | Safety: `receiptNamesSubmission`                                                                                           |     14 |
|                    | `history-clean-late`      | Safety: `exactDirty`                                                                                                       |     14 |
|                    | `history-revive-redo`     | Safety: `redoFollowsBranch`                                                                                                |      5 |
|                    | `history-silent-failure`  | Liveness: `answered`                                                                                                       |     16 |
|                    | `edit-history-unfair`     | Liveness: `answered` (without fair `complete`)                                                                             |     20 |
| `competing-orders` | `competing-orders`        | Passes (`onePerCursor`, `nextMatchesCursor`, `freshAccepted`, `onlyWinnerAcknowledged`, `winnerNeverStale`, `bothSettled`) |     37 |
|                    | `compete-no-cursor`       | Safety: `onePerCursor`                                                                                                     |      4 |
|                    | `compete-wrong-ack`       | Safety: `onlyWinnerAcknowledged`                                                                                           |      4 |
|                    | `compete-stale-retry`     | Safety: `winnerNeverStale`                                                                                                 |     11 |
|                    | `compete-drop-retry`      | Liveness: `bothSettled`                                                                                                    |     31 |
|                    | `compete-stale-replan`    | Safety: `nextMatchesCursor`                                                                                                |     20 |
|                    | `compete-overrefuse`      | Safety: `freshAccepted`                                                                                                    |     19 |
|                    | `competing-orders-unfair` | Liveness: `bothSettled` (without fair `reconnect`)                                                                         |     37 |
| `volley`           | `volley`                  | Passes (`choicesBeforeDamage`, `noLateActor`, `replayAgrees`, `nextPhase`)                                                 |     24 |
|                    | `volley-early-damage`     | Safety: `choicesBeforeDamage`                                                                                              |      6 |
|                    | `volley-needs-reveal`     | Safety: `replayAgrees`                                                                                                     |     15 |
|                    | `volley-add-late`         | Safety: `noLateActor`                                                                                                      |     11 |
|                    | `volley-wake-stalls`      | Liveness: `nextPhase`                                                                                                      |     20 |
|                    | `volley-unfair`           | Liveness: `nextPhase` (without fair `advance`)                                                                             |     24 |
| `market-ledger`    | `market-ledger`           | Passes (`once`, `paidStock`, `covered`, `reconciled`, `legacySettled`)                                                     |     14 |
|                    | `charge-twice`            | Safety: `once`                                                                                                             |      8 |
|                    | `missing-unit`            | Safety: `paidStock`                                                                                                        |      3 |
|                    | `overdraft`               | Safety: `covered`                                                                                                          |      8 |
|                    | `wrong-debit`             | Safety: `reconciled`                                                                                                       |      3 |
|                    | `forget-payout`           | Liveness: `legacySettled`                                                                                                  |     20 |
|                    | `payout-twice`            | Safety: `once`                                                                                                             |      8 |
|                    | `market-ledger-unfair`    | Liveness: `legacySettled` (without fair `advanceDay`)                                                                      |     14 |

## Fairness assumptions and model bounds

Every liveness property depends on weak fairness (`@fair`) on the protocol actions that advance recovery or delivery. Parameterized `@fair` actions (such as `settleFlush(result)`, `commit(reply)`, `respond(result)`, `serve(id)`, `replan(view)` and `finishChoices(action)`) use existential weak fairness over their parameter domain (`∃param`). Each family includes one explicit `-unfair` control that strips `@fair` from a single progress action to prove the temporal property actually depends on fairness; the remaining `@fair` actions are not individually stripped.

| Family             | Fair actions                                             | Explicit bounds and simplifications                                                                                                                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campaign-write`   | `settleFlush`, `adopt`, `retry`                          | One campaign, one discard-time flush, at most one edit before adoption, one reload; no edits after adoption. `conflict` counts as `resolved` (conflict surfaced cleanly, leaving user resolution out of model scope).                                                                                     |
| `solo-settlement`  | `submit`, `commit`, `restart`                            | One match, at most one outage (`interrupt` once, or one lost reply if not interrupted). Repeated outages and multi-match concurrent writes are out of scope.                                                                                                                                              |
| `edit-history`     | `respond`, `complete`                                    | History depth 1, single library writer, one in-flight save whose server decision is separated from reply delivery. In `redoFollowsBranch`, the `draft === 'A' \|\| future === ''` clause holds by construction; `history-revive-redo` tests the branch-clears-redo clause.                                |
| `competing-orders` | `serve`, `reconnect`, `replan`                           | Two initial orders at cursor 0 plus one replanned order C (which may first be planned against an old cursor before replanning on the current cursor). The winner's initial reply is always modeled as lost so the retry path is always exercised; direct reply delivery without loss is not modeled here. |
| `volley`           | `lockShooter`, `finishChoices`, `resolveShot`, `advance` | One shooter, one last actor (lock or eject), one skipped pilot who can wake, one reload. `closed` copies `shot`, so `replayAgrees` and `noLateActor` hold by construction in the baseline and are exercised via `volley-needs-reveal` and `volley-add-late`.                                              |
| `market-ledger`    | `upgradeReader`, `advanceDay`                            | Fixed starting balance (6), two offers (costs 4 and 3), one duplicated legacy contract entry (payout 1). Purchases may interleave before, between or after the two queue visits.                                                                                                                          |

These offline models import no application code; they verify bounded protocol designs. Product behavior is verified by the paired Jest model-check and SQLite suites below.

## Matching product suites

| Offline family       | Production Jest suites                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campaign-write`     | `src/stores/campaign/__tests__/campaignPendingWriteSchedules.modelCheck.test.ts`                                                                                                                                                                                                      |
| `solo-settlement`    | `packages/server/src/lib/campaign/battle/__tests__/soloSettlementSchedules.test.ts`                                                                                                                                                                                                   |
| `edit-history`       | `src/stores/__tests__/unitEditHistoryLibrarySave.modelCheck.test.ts`                                                                                                                                                                                                                  |
| `competing-orders`   | `packages/server/src/lib/multiplayer/server/__tests__/ServerMatchHost.twoActorInterleavings.test.ts`                                                                                                                                                                                  |
| `volley`             | `packages/engine/src/utils/gameplay/__tests__/sequencedCombatModel.modelCheck.test.ts`, `packages/engine/src/utils/gameplay/__tests__/sequencedTurnModel.modelCheck.test.ts`                                                                                                          |
| `market-ledger`      | `packages/server/src/lib/campaign/authority/__tests__/campaignHireOfferCommand.modelCheck.test.ts`, `packages/play/src/lib/campaign/processors/__tests__/contractPayout.modelCheck.test.ts`, `packages/play/src/lib/campaign/markets/__tests__/unitMarketPurchase.modelCheck.test.ts` |
| `combat-reconnect/*` | See [combat-reconnect/README.md](combat-reconnect/README.md#product-tests-for-the-same-behavior)                                                                                                                                                                                      |

## Run

Provide your own trusted, already unpacked `tla@0.0.22` directory (with `@typescript/typescript6` resolvable). The runner never fetches or installs packages; it checks `package.json` name and version only.

```powershell
# List all 64 cases
node scripts/verification/check-models.mjs --list

# Run all 64 cases (23 combat-reconnect + 41 expanded cases)
node --stack-size=6400 scripts/verification/check-models.mjs <package-dir>

# Run a subset by case ID
node --stack-size=6400 scripts/verification/check-models.mjs <package-dir> competing-orders compete-stale-replan market-ledger

# Run only the 23 combat-reconnect cases
node --stack-size=6400 scripts/verification/combat-reconnect/check-models.mjs <package-dir>
```

The runner emits one JSON line per case and a final `{"summary":true,"ran":N,"failed":F}` line on stdout, exiting `0` only when every expected pass, safety counterexample trace, liveness lasso, distinct state count and witness end-state matches with zero compiler notes.
