# R11a part 2: replay fidelity writer 2

Recorded 2026-12-11 (`date -u`). Branch `fix/d8-fidelity-writer-port` on main
`debfac0a7`. The writer stamp was ported as one new commit onto the merged
reader v2 (#3549, `24b5a6ba1`) and the stored-log reader gate (#3599,
`beb7f806d`). The 2026-11-10 local writer `42ea2984d` was used only as the
source of intent.

## Behaviour

New GameCreated producers stamp `replayFidelityVersion: 2`
(`CURRENT_REPLAY_FIDELITY_VERSION`). The stamp adds no rule, RNG draw,
ordering change or exactness guarantee. The reader maximum stays
independently 2. Import, storage, recovery, adoption and the live mirror keep
the supplied value. An absent stamp stays absent and reads as 1.
`REPLAY_FIDELITY_RELEASES` freezes releases 1 and 2 as rule-free, and the next
semantic rule must arrive at exactly writer 3
(`src/types/gameplay/ReplayFidelityVersion.RULES.md`).

The stored-log gate (`isReplayLogAboveReaderMax`) now checks every GameCreated
on its own. A stamp above the requester's maximum refuses the log whatever
malformed stamps come before or after it. A log whose only problem is a
malformed stamp is still served, and the requester's reader refuses it.
Every stored-log GET sends `REPLAY_FIDELITY_READER_MAX_QUERY`.
`scripts/__tests__/replay-fidelity-reader-max-callers.test.ts` rejects a
literal `replayFidelityReaderMax=<n>` anywhere in `src`, `e2e` or `scripts`,
and rejects any gated-route GET without the constant. The E2E copy in
`e2e/helpers/replayFidelity.ts` exists because E2E modules cannot import app
code; the same test pins it equal to the app constant.

## Producer audit (current main)

Search: GameCreated / `game_created` constructors, plus `createGameSession`,
`createGameCreatedEvent`, `createInteractiveSession`, `runToCompletion`,
`buildHostSession` and `createDemoSession` callers, in `src`, `scripts` and
`e2e/helpers`, excluding tests.

| Producer                                                                                        | Where                                                                                                                                                                                                                    | Result                                                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Shared factory (both overloads)                                                                 | `src/utils/gameplay/gameEvents/lifecycle.ts` `createGameCreatedEvent`                                                                                                                                                    | Stamps 2                                                                  |
| Direct runner                                                                                   | `src/simulation/runner/SimulationRunner.ts` GameCreated builder                                                                                                                                                          | Stamps 2                                                                  |
| Runtime demo                                                                                    | `src/__fixtures__/gameplay/demoSession.ts` literal GameCreated                                                                                                                                                           | Stamps 2                                                                  |
| Session constructor                                                                             | `gameSessionCore.ts` `createGameSession`                                                                                                                                                                                 | Via the factory                                                           |
| Engine and interactive sessions                                                                 | `GameEngine.ts` `runToCompletion` / `createInteractiveSession`, `InteractiveSession` constructor                                                                                                                         | Via the factory                                                           |
| MP host and co-op mission                                                                       | `ServerMatchHostBootstrap.ts` `buildHostSession`, `ServerMatchHost.create`, `coopMissionCreate.ts`                                                                                                                       | Via the factory                                                           |
| Pre-battle, lobby, encounter, quick game, quick resolve, fast-forward, combat seed, P2P genesis | `preBattleSessionBuilder.ts`, `lobbySessionBuilder.ts`, `EncounterService.ts`, `useQuickGameStore.actions.ts`, `QuickResolveService.ts`, `fastForwardCombatRunner.ts`, `combatSeedDerivation.ts`, `p2p/mirrorSession.ts` | Via the factory                                                           |
| Stories, E2E proof page, tactical scenarios                                                     | `NetworkedGameSurface.stories.tsx`, `pages/e2e/networked-command-proof.tsx`, `src/testing/tactical-map.*`                                                                                                                | Via the factory                                                           |
| **New since 2026-11-10**                                                                        | `scripts/perf/engine-harness.play.ts` (`createInteractiveSession`)                                                                                                                                                       | Via the factory                                                           |
| E2E seeded history                                                                              | `e2e/helpers/matchLogSeeding.ts`                                                                                                                                                                                         | A fixture history, written as a retained (absent, v1) log; not a producer |

Hydration (`hydrateGameSessionFromEvents`), cold recovery, server recovery
(`MatchRecovery.rebuildSessionFromEvents`), adoption
(`InteractiveSession.fromSessionAsync`, `recoverServerInteractiveSession`), the
projector fold and the live mirror (`buildMirrorSessionGated`) all take the
supplied events. None calls the factory. `replayFidelityWriter.test.ts`
checks absent, 1 and 2 through every one of these paths.

## Lock movement: strip proofs only

The engine lock input is unchanged:
`{type, turn, phase, actorId ?? null, payload}` → JSON → `canonicalizeJsonV1`
→ UTF-8 → SHA-256. Main's encoder input was captured before the stamp, then
again with it. Only the GameCreated payload's own `replayFidelityVersion` was
deleted from the stamped capture.

| Lock             | Prior (main)                                                       | New                                                                | Proof                                                                                             |
| ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| 42 event lock    | `2e6518e7722bb8fedc5212f0a83b0b67f4568ab56326e54266cc2d94608c0de1` | `729e77594b25d0407b914a7149bdd421375fbe38c01ff0be0f94e44139076a99` | Stripped JSON and JCS equal the prior bytes (31,754 each); stripped SHA-256 equals the prior lock |
| 12345 event lock | `ea0c95e235a4bcdaddaf5e2e2f8da5c4383decb0d2b512d68d69967775821036` | `50aff6ea78a927464e66f19c9c1fa068080de805053e2a8a88db9eb5b1b31a2d` | Stripped JSON and JCS equal the prior bytes (77,293 each); stripped SHA-256 equals the prior lock |

The engine test also deletes only the stamp and asserts both prior hashes, so
any RNG or ordering drift still fails. The unit locks
(`46bfa4fe…`, `ef7ae9e2…`), declarations and outcomes did not move. The
historical recording (`combat-midbattle.matchlog.json`, 58,703 bytes,
`4366ce6c…`) is byte-identical and stays unstamped.

`DeepSwamp.continuationFidelity.test.ts` compares a new session's stored
bytes with a 2026-11-11 capture. Its fixture and provenance hashes are
unchanged. The test now deletes only the creation stamp before the byte
comparison and asserts that the stamp is 2. The captured bytes come back
exactly.

`combatOutcome.test.ts` hashes `deriveCombatOutcome` output for a completed
session. The only field that changed is `report.log[0].payload`, the
GameCreated stamp. The test now asserts the stamp is 2 and deletes only that
key before deriving. The prior hash
(`3e69855f1db48ccb358c1df0f2197ba8a604c841ff95dbc8e785f6d2b8d0b610`) comes back
unchanged.

Multiplayer test fixtures that join a now-stamped match directly through
`handleSessionJoin` pass the current reader maximum, as a real client's
SessionJoin does. Production admission is unchanged.

## Mixed versions

The reader ships with this writer, so a pre-#3549 tab or peer is the only
reader that cannot fold version 2:

- Stored-log routes answer it with 409 and the reload reason.
- P2P launch stays disabled (B1).
- Multiplayer join refuses an absent capability before any seed.
- Saved-game load and file upload refuse through the strict readers.

The next release's notes must tell co-op peers and replay viewers to run the
same version.
