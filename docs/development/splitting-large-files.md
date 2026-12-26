# Splitting the largest files

A plan that is not carried out yet. The owner decided on 24 December 2026 to split the largest code files in one go, when no other branch is open, and on 25 December that the type-only imports follow it. This page holds what a rehearsal on 25 December showed. Delete it when both are done.

A file counts as too large above 400 code lines, the limit of the lint warning. In the rehearsal, on main `520d835dce`, 152 files were above it. Moving whole functions, types and tables cut 124 of them into 146 new files, and 42 stayed above the limit. Nothing was merged. The scripts of the rehearsal are not in this repository.

## The rules of a move

- Move whole top-level names only, and change no behaviour. Name a new file after the old one and its content, such as `movementIntent.budget.ts`.
- The old file passes on every name it had, so no importer has to change.
- Two files must not import each other because of a cut, and no variable may be assigned from another file.
- A page in `src/pages/` cannot be split beside itself, because a new file there becomes a web address. Its parts go to `src/pages-modules/`.
- Leave the miniature files alone.
- Six lists of file names have to follow: `config/playwright/shared-flows.json`, `scripts/jest/cached-tests.js`, and the tests `lifecycleGateCensus`, `capturedAtOwner`, `editableMechProjection.callers` and `gameSessionLiteralOwnership`.
- Remove a byte order mark that would end up inside a file.

## On the day

Main moves on, so rehearse and merge on the same day. In the evening of 25 December only 105 of the 124 cuts still fitted.

1. **Move,** in a clean worktree with its own packages. Format.
2. **Importers.** Where at most 12 files import an old file, let them name the new files; in the rehearsal these were about 255 files. An old file stops passing names on when nothing needs it. Files that a test mocks, or that are taken whole (`export *`, `require`), keep passing names on: a mock on the old path would not reach code that imports the new file. Drop this step if it gives trouble.
3. **Return types.** Moved helpers are now exported, so about 12 need a written return type. Leave the one in `VehicleStatusBar.state.tsx`, and do not silence its warning.
4. **Check** types, lint and the tests that touch the files or read their names as text. The full suite, the browser tests and a production build were never run on a rehearsal, so let GitHub run them before merging.

One pull request with a commit for each of the first three steps. In the rehearsal the types were clean after all three, and the 80 test files that step 2 touches passed.

## Three files need a design

They hold players' data or running games, so review them strictly.

- **`ServerMatchHost.ts`:** one class whose methods share about 40 fields. Give joining, delivery and pause each an owner of its state.
- **`DurableMatchStore.ts`:** move `appendCommandBatch`, `recoverJournalBatches` and `mirrorCommittedBatch` to an object of their own. This worked in a rehearsal.
- **`useCampaignPersistenceStore.ts`:** one cycle with shared timers and counters. Its types and its requests can move; the save function, 221 lines, needs a cut inside.

## Files that need a cut inside

Read from the outline of each file, not tried.

| File                                                                             | Proposal                                                                                                                         |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `InteractiveSession.ts`                                                          | Opening and recovery to `InteractiveSession.open.ts`. Reaching 400 lines needs a design: callers would name the orders directly. |
| `BotPlayer.ts`                                                                   | `playMovementPhase` and `playAttackPhase` to a file each.                                                                        |
| `SimulationRunner.ts`                                                            | `run` is 457 lines: set-up, one turn, result.                                                                                    |
| `weaponAttackHitResolution.ts`                                                   | One function of 609 lines: before the hit, spread of damage, critical hits and ammunition.                                       |
| `validate-bv-crit-scan.ts`                                                       | One loop of 670 lines: a function for each kind of item.                                                                         |
| `combatProjection.rangeHex.ts`                                                   | One function of 368 lines: the invalid states, the to-hit part, the result.                                                      |
| `gameSessionAttackResolution.ts`                                                 | The body of the loop in `resolveDeclaration` becomes a function.                                                                 |
| `GameSessionStateTypes.ts`                                                       | One interface; splitting it needs `extends`, and `check-domain-ownership` names the file.                                        |
| `quirkModifiers/catalog.ts`                                                      | A table: quirks of weapons and of units.                                                                                         |
| `unitMarketDesigns.ts`                                                           | A table: by unit type.                                                                                                           |
| `shownEvents.unit.ts`, `EventLogDisplay.conditionText.ts`                        | One table each: two tables, joined.                                                                                              |
| `CampaignSyncSession.ts`                                                         | `joinMember` and `resyncGuest` to `CampaignSyncSession.join.ts`.                                                                 |
| `GameplayLayout.tsx`                                                             | Hooks for the tokens, the composer and the actions.                                                                              |
| `GameplayLayout.mapPanel.tsx`, `SoloBattleBoard.tsx`, `NetworkedGameSurface.tsx` | The board, the controls and the orders as components of their own.                                                               |
| `useGameMovementPlanning.ts`                                                     | The two hover functions to `useMovementHover.ts`.                                                                                |
| `CampaignDashboardPage.tsx`                                                      | `handleGenerateMission` to a hook, the drawn part to a component.                                                                |
| `CampaignRefitCommandBar.tsx`                                                    | The drawn part to a file of its own.                                                                                             |
| `pre-battle.tsx`, `lobby/[roomCode].tsx`                                         | The drawn parts to `src/pages-modules/`.                                                                                         |
| `useGameplayStore.ts`                                                            | `commitComposedMovement`, `setLocalMatchStatus` and `handleInteractiveTokenClick` to the parts that exist.                       |

These are at most 31 lines over, so one more helper, method or hook out is enough: `criticalSlotEquipment.ts`, `weaponAttackShots.ts`, `vehicle/mountedWeight.ts`, `DurableMatchStore.record.ts`, `SQLiteEventJournalWriter.ts`, `InMemoryMatchStore.ts`, `CampaignCoopRouteSurfaceConnected.tsx`, `UnitEditorWithRouting.tsx` and `CampaignCoopEntryPanel.tsx`. Better left as they are: `TerrainProperties.ts`, `validate-bv-ammo-rules.ts` and `HexMapDisplay.state.tsx`. `useHexMapStateFromEvents.ts` has no proposal.

## Afterwards: type-only imports

A pull request of its own, after the splits. It switches on `verbatimModuleSyntax` for `src/` and changes about 700 files. The rehearsal on 24 December ended without errors and touched no miniature file.

1. Check the types with a copy of the root `tsconfig.json` that has the option on.
2. Let a script turn every name reported as TS1484 or TS1205 into a type import. An import of types alone must become `import type`; otherwise the bundler keeps an empty import.
3. Repeat until nothing is reported, then add the option to the root `tsconfig.json` and format.
4. Run all checks, an ordinary build, and compare the page sizes.

`noImplicitReturns` still waits for four places in `src/components/gameplay/miniatureAssets`.
