# MekStation cleanup plan | 26 December 2026

**Keep one repository and four source packages. Start with unused code, then cut the work a player pays for on first use.** Reserve the broad file moves for the agreed quiet window. The hardest decisions are who owns a change to a running game, when a screen needs the full rules, and what an installation can do without a network.

This is a local review of `origin/main` at `dc1ba41e2d454c6dce90a725a965a7773046a978`. [Production measurements and hardware trials](2026-12-26-maintenance-and-packaging.md) are tied to their original builds. No production code, test, release, model pin or CI rule changed in this review.

## Keep the boundaries and clarify the interfaces

| Owner  | Production files | Responsibility                                                                          | What to improve                                                                                                                                                                                     |
| ------ | ---------------: | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine |            2,584 | Rules, simulation, construction, shared types                                           | Keep rule results independent of storage. Give the equipment loader a reader so the rules never choose between a filesystem and compiled data.                                                      |
| Play   |              677 | Campaigns, sessions, replay, event history and host contracts                           | Keep the campaign host and store interface here. Replace the SQLite type exposed by the append guard with the smallest contract its callers need, preserving same-transaction refusal and rollback. |
| Server |              712 | SQLite, online matches, authorization, sockets and HTTP, including the Pages API routes | Keep the live battle host, delivery and durable writes here. Both server entry points should continue using the same handlers.                                                                      |
| Web    |            2,474 | Routes, page workflows, shared components, UI state                                     | Keep routing in pages. Put launch, recovery and connection workflows in page modules. Keep reusable display pieces below those modules.                                                             |

The [package rules](../../packages/README.md) let Play import Engine and let Web and Server import both. The [checker](../../scripts/qc/boundaries/check-boundaries.mjs) enforces these directions. Its test coverage is configured for Engine, Play and Server. It does not restrict all the paths a caller may reach inside an allowed package. Electron has a separate install and runtime. Unit and equipment data stay with the app. Artist files stay in the separate model repository.

The current boundary check has **one exception**. The [Workshop](../../src/pages/gameplay/miniatures.tsx) calls a [catalog helper](../../src/pages-modules/gameplay/miniatureWorkshopCatalog.ts) that imports the Node unit service during the build. No browser leak was demonstrated. After miniature work settles, let the build step read the canonical unit index and pass a small typed input to the same pure grouping and ordering code. Compare serialized props, featured order, variant IDs and the browser dependency graph. Remove the exception only when the dependency actually disappears. A wrapper that just redirects the same import would leave the problem intact.

Use small contracts for specific jobs. Web references 860 distinct Engine modules and 320 Play modules including types and dynamic imports. The gameplay type index alone has 619 cross-package source references. This measures how many callers a change could affect. It says little about shipped JavaScript. Follow the [local battle log adapter](../../src/lib/p2p/localBattleHost.ts) for a useful example of a small contract and deferred implementation. Avoid package-wide export indexes.

## Work in order

### 1. Start small while other branches are active

- **First change.** Remove the 16 unused imports in the current lint report, after checking whether any module must still run for its side effects. Review the unused parameter separately for callback compatibility. Run the touched tests, types and lint. No unrelated formatting.
- **Second change.** Reproduce or rule out the missing callback dependency in [useCustomizerRouter](../../src/hooks/useCustomizerRouter.ts) with navigation and recovery tests. A dependency change can change behavior. Keep it separate from import removal.
- **One rule at a time.** The older [terrain modifier](../../packages/engine/src/utils/gameplay/toHit/environmentModifiers.ts) and two [diagnostic helpers](../../packages/engine/src/lib/command-screen/commandDiagnostics.ts) have definitions and re-exports but no direct production call found by name. Audit public callers, compare representative inputs against the actual live path and preserve any useful coverage there before retiring a symbol. Keep stored fields and deliberate network mirrors until compatibility is proved. Remove stale plan references while retaining the reason for the code. The living records are local rules, [owner decisions](../OWNER-DECISIONS.md) and [open work](../OPEN-WORK.md#building-mekstation).

### 2. Profile one path that makes the app feel heavy

The production manifest of build `1798328901956` at `333f616e1a` lists 220,172 gzip bytes on Home, 1,034,553 on the campaign list, 1,028,546 on Timeline and 1,433,686 on campaign detail. Of the 41 list scripts absent on Home, **38 are shared with both Timeline and detail**. They account for 791,288 of 817,316 additional bytes. This is a lead for tracing. It cannot predict how many bytes could be removed or the delay on a phone.

- The [list](../../src/pages/gameplay/campaigns/index.tsx) already fetches summaries. It also subscribes to open, damaged, local-only and rehydrated state. [Timeline](../../src/pages/audit/timeline.tsx) reads the same campaign store. The [co-op panel](../../src/pages-modules/gameplay/campaigns/CampaignCoopEntryPanel.tsx) imports creation and persistence. [Campaign actions](../../src/stores/campaign/useCampaignStore.actions.ts) reach day processing and salvage.
- Compare the existing screen with an experiment that keeps the summaries and a small, reactive view of the active campaign. Defer create, join and open commands until needed. Keep one authoritative store. Verify locally held campaigns, omitted records, damaged saves, roster counts, adoption, co-op, switching and reload. Time the next action as well as first usable paint. Discard the change if the delay simply moves to the next click.
- Measure [background equipment initialization](../../src/pages/_app.tsx) separately. A prior trial accelerated Home but delayed Customizer and lost a saved Quickdraw's Battle Value. Prove every synchronous price, ammo and alias lookup has its inputs before deferring initialization. For battle, count full-map line-of-sight recalculations during selection and aim before considering caching. Keep the viewer's information and exact outcomes intact.

### 3. Prepare the large-file change for a quiet window

Current lint reported 179 file-length warnings, split across 86 Engine, 17 Play, 19 Server and 57 Web files. It also reported 34 missing return types, 17 unused declarations, 10 console calls and one hook dependency warning. No errors. File length is a sorting aid. A coherent table can stay together.

Follow the existing [split rehearsal](../development/splitting-large-files.md). Rehearse again on the actual merge day when other work is closed. Leave miniature files to their owner. The rehearsal's 124 moves were provisional. Preserve exports and mock paths, check cycles, update all six path-sensitive inventories and compare results before changing imports. Keep mechanical moves, caller changes and type annotations in separate commits. Run affected suites, browser routes and a production build before landing.

| Area                                                                                                                                                                                                                        | Smallest useful separation                                                                                                   | Evidence to preserve                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [Lobby](../../src/pages/multiplayer/lobby/[roomCode].tsx), [pre-battle](../../src/pages/gameplay/encounters/[id]/pre-battle.tsx), [mission launch](../../src/pages/gameplay/campaigns/[id]/missions/[missionId]/launch.tsx) | Move workflow and view code to the matching page module. Leave address parameters and page exports in place.                 | Links, redirects, reload, automatic seating, launch and refusal behavior. No new route.          |
| [ServerMatchHost](../../packages/server/src/lib/multiplayer/server/ServerMatchHost.ts), 2,152 code lines                                                                                                                    | Assign join, pause and per-viewer delivery state to clear owners. Keep one order coordinator.                                | Permission refusals, private views, reconnect, exact event order, replay and next seeded action. |
| [DurableMatchStore](../../packages/server/src/lib/multiplayer/server/DurableMatchStore.ts), 1,565                                                                                                                           | Keep command append, journal recovery and mirroring together behind the existing store contract.                             | Same transaction, rollback on failure, one receipt on retry, recovery after a crash.             |
| [Campaign persistence](../../src/stores/campaign/useCampaignPersistenceStore.ts), 1,527                                                                                                                                     | Extract request construction and decoding first. Keep debounce timers, pending edits, revisions and retries under one owner. | Save during navigation, restart, blocked or damaged save, conflict, registration and reset.      |

Design and test the three stateful changes separately from the mechanical moves. Stop on a changed replay, digest or golden and identify the cause. Once the splits land, do the web type-only import conversion in its own PR. Engine, Play and Server already enable the stricter import, return and indexed-access options.

### 4. Prove a clean offline installation before distribution

This can proceed alongside the source work. Build from clean inputs, record the file inventory and compare it with a build containing the separately staged pinned assets. The earlier standard standalone contained **606 sheets and zero of 1,956 pack members**. The separately verified pack adds about 1.73 GB expanded. A checkout containing ignored models can silently change the output. Test absent, incomplete and verified pack states, including the new split-weapon loader with missing stock data. The player should still be able to play tactically without artist assets.

Start on Windows x64 and Linux x64 with integrated graphics, slower storage and 4–8 GB where appropriate. Validate native SQLite in the actual packaged runtime. Test a fresh profile, disconnected sheet printing, a saved campaign, an interrupted update, restart and exact recovery. Align the stale Windows ia32 default with the actual x64 release. Verify Docker's sheet inputs in a disconnected container. Test macOS architectures and physical phones separately. The [test matrix](2026-12-26-maintenance-and-packaging.md#hardware-evidence-and-next-tests) describes the other targets. Record bytes, memory and timing as advisory observations.

## Decision and verification

The inexpensive alternative is to leave the file structure alone and optimize the campaign entry path only. That could help the player quickly while leaving the high-risk state boundaries obscure. Keep both efforts independently measurable. Reopen the repository decision only when all [four 60-day conditions](../OWNER-DECISIONS.md#splitting-the-repository) hold, including a real external consumer.

| Assessment question                             | Decision                                                                                                   |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Altitude · What should improve?                 | Apply. A developer can change one rule in one place and a player can install, play and resume offline.     |
| Depth · What is verified?                       | Apply. Compare actual source imports, emitted files and focused behavior checks.                           |
| Challenge · Would shorter files make it faster? | Apply. Require route and interaction measurements for a speed claim. A pure move should preserve behavior. |
| Range · Is another method needed?               | Skip. Existing package checks, restart tests and measured builds cover the current decision.               |
| Stretch · Can it work on modest devices?        | Defer the hardware claim until a real slow machine and a physical phone complete the recorded scenarios.   |
| Ambition · Which approach lasts?                | Apply. Reduce coupling and prove installation together, without a repository migration.                    |

At `dc1ba41e2d` the checks passed for 6,447 production files and 4,134 checked tests or fixtures, 14,862 files under agent invariants, 21 domain ownership rules and 606 required sheet files. The Node checks passed 77 tests. Eleven selected Jest suites passed 179 tests covering campaign list, pending writes, routing, reconnect, refusal privacy and durability. Those checks exercise current behavior. They do not exercise the proposed moves or certify an installer.

Reproduce from the measured checkout with its existing dependencies and local sheets. The two evidence folders contain the file list, probe source and logs.

```bash
D="$HOME/.cache/mekstation-toolchain/tmp-final/maintenance-333f616e1a"
F="$HOME/.cache/mekstation-toolchain/tmp-final/maintenance-dc1ba41e2d"
npm run qc:boundaries
npm run qc:agent-invariants
npm run qc:domain-ownership
npm run validate:assets:strict
npm run --silent lint -- --format=json --threads=3 src packages
node --input-type=module < "$D/imports.txt"
node --test --test-concurrency=2 scripts/{qc/boundaries/check-boundaries,ci/check-server-runtime,ci/package-contents,ci/standalone-copy}.test.mjs
mapfile -t cases < "$F/focused.txt"
node node_modules/jest/bin/jest.js --runTestsByPath "${cases[@]}" --maxWorkers=2
node "$F/common.mjs" "$D/image/.next"
```
