# Combat reconnect, rewind and bounded verification

The [initial audit](2026-12-18-tla-ts.md) reproduced five failures in a running MekStation client, host and pair of SQLite databases. All fifteen cases now pass, including the ten original controls. This work keeps the default journal setting and the stored event and digest formats. It adds no package dependency or CI step. Other development was in progress in the same worktree.

## What the original probe now shows

| Scenario                                                       | Before the fix                                                        | After the fix                                                                                                |
| -------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Guest offline during rewind with an unsent Concede             | The old order ended the replacement battle.                           | No resend. The replacement stayed at two events.                                                             |
| Same disconnect with an unsent phase advance                   | The old order rolled initiative on the replacement.                   | No resend or extra initiative roll.                                                                          |
| Phase advance committed, reply lost, then rewind               | A new event reached the match store despite a rejected journal write. | The host, store and journal stayed at two events through reopen and recovery.                                |
| Guest offline with no pending order                            | A fresh event collided with the guest's old delivery numbering.       | The guest applied the new history and the next event without a collision.                                    |
| Phase advance committed, reply lost, unchanged journal history | The same order stayed pending across reconnects.                      | The first verified retry settled it. Two more reconnects sent no retries and the log stayed at eight events. |

All ten control cases also passed. The [original measurements](2026-12-18-tla-ts/observations.json) describe behavior before these fixes. The [new results](2026-12-18-tla-ts/verification.json) include the probe hash, the fifteen outcomes and the four checks that reopened both SQLite files.

## What changed for players

New matches still use [legacy dispatch by default](../../src/lib/multiplayer/server/matchJournalAuthority.ts#L30-L38). Without a journal head, the GM cannot rewind a battle. The rewind and journal recovery results below apply to matches with recorded journal history. The [recovery code](../../src/lib/multiplayer/server/ServerMatchHost.ts#L399-L408) checks the stored history even when the process default is off.

- An order from before a rewind can no longer end the replacement battle or advance its phase. A reconnecting player receives the current history even if they missed the rewind while offline. A new order issued after seeing the replacement still survives a disconnect on that history.
- In a journal-authoritative match, a player whose reply was lost can resend the original request. The server checks the actor, match, history, id and full intent before returning a private acknowledgement. This also works when the earlier publication already drained. An acknowledgement reveals no receipt, hidden event count or internal branch identifier.
- When the match store commits but the journal is unavailable, the host withholds the pending events. The client retries a confirmed order on a later heartbeat or replay. A different seat joining or issuing an order can trigger recovery in the author's absence. Recovery verifies and applies the saved batch once. Tests compare subsequent events and dice against an uninterrupted battle.
- When a sealed shot becomes visible, all connected tabs for the same player receive it once at the same delivery number. The hidden order consumes no number for an unauthorized viewer.
- A GM can preview a rewind without exposing the control to other players. The confirmation stays inside the viewport, traps keyboard focus and returns focus to the trigger when dismissed. Escape cancels. A backdrop click cannot reach the battle map.

The [order and recovery rules](../../src/lib/multiplayer/server/matchIntentIdentity.rules.md) link to the production code and primary regression suites. The [wire contract](../../src/types/multiplayer/Protocol.ts) defines the viewer head and private acknowledgement. A viewer head identifies the history seen by that seat. Membership and permission checks still run on the server.

## Recovering a mismatched live state

A fault injected during a journal retry exposed a second way to stall a match. The host rebuilt the correct state from disk but still held the command as pending. A later order received a storage error even after the journal recovered. Without a prior outage, the new order could go through while the older batch remained unpublished.

The host now checks both the saved receipt and the rebuilt state. An order ID can change without changing the game state, so the receipt has to cover the event payload too. The failing attempt sends no success frame. A later retry, join or order verifies the pending receipt and resumes delivery without applying the batch twice. An incomplete or inconsistent rebuild leaves the prior live head in place. The [SQLite cases](../../src/lib/multiplayer/server/__tests__/journalMirrorFailClosed.sqlite.test.ts) exercise both interruption points with and without an explicit retry. They also inject a short read and a changed order ID with unchanged event IDs.

## The ending that survived a rewind

A guest conceded while the journal was unavailable. The match store committed the ending, receipt and outcome, but the live match stayed active. A GM rewound below the last mirrored command. The original result survived the cut and could be published on a later command or restart. The replacement battle could not record its own result because the old one still occupied the only live slot.

[The store](../../src/lib/multiplayer/server/DurableMatchStore.supersede.ts) now checks whether the removed events contain the committed ending. It moves the result to `mp_combat_outcome_outbox_superseded` in the same transaction as the cut. The archive keeps the exact payload, version, creation and notification times, cut sequence and time. Repeating the cut or removing events after an ending leaves a retained result alone. A failed archive or a later receipt deletion rolls back the whole cut. The live slot still refuses a second result.

[The GM boundary](../../src/lib/multiplayer/server/history/CombatRewindBoundary.ts) applies after authorization. The two reasons to close a combat-only rewind have different consequences.

| Fact                                              | Result                                                                                                                                                                                    |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The campaign accepted a result                    | Preview and commit refuse with `campaign-receipt-delivered`. Older deliveries without an outbox row use the match id. Coordinated correction retains its versioned replacement procedure. |
| The match completed without a campaign receipt    | Preview and commit return HTTP 409 with `match-completed`. A completed match cannot reopen. The previous success response left a new history with no active host to resume it.            |
| Only the in-process notification timestamp exists | This alone does not establish campaign delivery. An active match can still be rewound.                                                                                                    |

The commit rechecks both facts after candidate verification. The inbox check and activation share an immediate SQLite transaction. The match database is separate. The code refreshes its status immediately before that transaction and makes no claim of an atomic write across both databases. A late refusal leaves the old history effective, blocks the candidate and releases the lease.

The [real-host test](../../src/lib/multiplayer/server/__tests__/ServerMatchHost.rewindPendingOutcome.test.ts), [storage tests](../../src/lib/multiplayer/server/__tests__/matchStoreSupersededOutcome.test.ts) and [coordinated correction tests](../../src/lib/multiplayer/server/history/__tests__/CoordinatedOutcomeCorrectionSaga.test.ts) cover the three paths.

## Where formal models helped

The [optional offline runner](../../scripts/verification/combat-reconnect/README.md) checks twenty-three bounded variants with the in-memory API of `tla@0.0.22`. Six variants satisfied their specified properties. Ten produced the expected safety counterexample and seven produced the expected progress counterexample. The weaker control that checks only whether the client cleared its pending flag passed even with the host stuck. The stronger property requires the host to catch up and the client to receive confirmation. Eventual progress assumes service recovers and requests and heartbeats continue.

The [rebuild model](../../scripts/verification/combat-reconnect/models/rebuilt-publication.tla.ts.txt) starts after a successful rebuild with delivery still pending. One variant reaches a repeating cycle in which the batch has been published but the host cannot accept another order. Clearing the pending flag as soon as service returns lets an order overtake the withheld batch. The verified design allows another order after the queued recovery operation. This check assumes a valid receipt and eventual service of the queue.

The models describe small protocols. The implementation checks use real TypeScript transitions, SQLite transactions and loopback WebSockets. The loopback harness supplies the authenticated identity. The browser runs exercise the application login and socket flow.

| Production checks                                                                                     | Explored bounds and evidence                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Sequenced turns](../../src/utils/gameplay/__tests__/sequencedTurnModel.modelCheck.test.ts)           | Three separate searches explored 174, 4,013 and 3,150 states without truncation. They cover 16 pass-only configurations, declarations in both physical windows, and a second turn. The attack search includes 580 shot declarations and 1,160 physical resolutions. |
| [Replay invariants](../../src/utils/gameplay/__tests__/sequencedTurnModel.invariants.test-helpers.ts) | Rebuild serialized prefixes, compare state and scheduler answers at live command boundaries, and check phase and activation rules inside a command. Two units and fixed rolls that miss limit the claims about hit and damage behavior.                             |
| [Customizer saves](../../src/stores/__tests__/unitSaveState.modelCheck.test.ts)                       | 108 states and 504 transitions with two draft contents and at most one outstanding save. Completion must compare against current edits.                                                                                                                             |
| [Miniature access](../../src/components/gameplay/battleMiniatures/__tests__/mapEquipment.test.ts)     | 72 combinations of mode, seat, current side and profile availability, plus three fog settings. This checks the roster calculation. Full hosted fog remains disabled.                                                                                                |

## Compatibility

- An unrewound host using legacy dispatch accepts the existing unmarked protocol. On journal-authoritative and rewound histories, clients need to send `Intent.expectedHead` with the viewer generation and delivery cursor. Journal clients must also recognize `IntentAck`. Upgrade clients and server together for those matches. [Restarting with the default off](../../src/lib/multiplayer/server/__tests__/journalAuthorityRecovery.test.ts#L757-L797) does not restore support for older clients on compatible journal histories. These tests did not exercise a rollback to an older server binary.
- The SQLite store adds nullable request fingerprints and branch ids to both receipt tables and creates the outcome archive on open. Existing receipts stay readable. An otherwise valid retry of a pre-upgrade receipt without request identity gets `DUPLICATE_INTENT`. The client can resync to see the committed result. No historical event or golden fixture was regenerated.
- A failure before commit ends the request. A temporary admission failure preserves automatic retry only for a previously confirmed commit. A permanent journal conflict blocks further decisions and requires investigation. Repeating a decision would risk a second result.

## Verification on 19 December 2026 UTC

Local Windows runs used Node 24.15.0 in the shared worktree based on `e200e8a2ae`. The counts below describe selected checks. They do not estimate real-world failure rates.

| Check                        | Result                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Maintained Jest suites       | 2,938 tests passed in 236 distinct suites. Each requested file had a passing result line and at least one executed test. There were no skipped, pending or empty suites.                                                                                                                                 |
| Original hosted probe        | All 15 cases passed, including four database reopen checks. These cases are separate from the maintained Jest count.                                                                                                                                                                                     |
| Mutation trials              | All 21 single changes made during compilation caused assertion failures in the corresponding whole-file test. None failed during compilation or setup. The tests run against unmodified code passed.                                                                                                     |
| Offline protocol experiments | All 23 variants matched the expected property, state count and outcome. The original 17 implementation variants reproduced the same output, including their counterexamples.                                                                                                                             |
| Chromium                     | 12 default, 6 shadow and 18 journal-enabled runs passed with no retries or skips. The same journey can appear under multiple settings. Six additional default-mode rewind cases confirmed HTTP 404 with `{"error":"no head"}` and ended as expected failures. Those six do not count as working rewinds. |
| TypeScript and architecture  | Both the project typecheck and a scoped check including all 103 changed TypeScript files passed. The architecture check examined 11,673 files and found zero violations. All four affected OpenSpec targets passed strict validation.                                                                    |
| Lint                         | No errors. The normal configuration retained the same nine file-length warnings as the baseline. A supplementary run including tests and both verification scripts checked 105 files with no warnings. The supplementary configuration has different file overrides.                                     |

The browser flows used actual page logins, match creation, socket traffic and GM confirmation. In the offline-guest case the harness held the reconnect handshake during the rewind. The same guest page then received the new generation and replacement replay, showed the disabled “Waiting for opponent” command and yielded the next move to the host. This case does not exercise offline fog restoration.

After removing application type imports from the browser helpers, we repeated E2E-20 and E2E-44 with the journal enabled. Both passed. The totals count each run once per setting. The two helpers produced identical JavaScript before and after the type change in both ESNext and CommonJS.

Some Node suites logged existing IndexedDB-unavailable and development-store warnings. The database checks use local SQLite files. No production database, deployed service, full repository Jest run, cross-browser matrix or hosted CI run was part of this verification.

## How to repeat the checks

The [verification record](2026-12-18-tla-ts/verification.json) lists the selected Jest paths, before-and-after cases, mutation sites, offline variants and browser case IDs. It separates the original reproduction from the maintained suites. The companion archive `MekStation-tla-ts-verification-2026-12-19.zip` contains the original probe, the mutation examples and the offline model results. It requires the same implementation and workspace dependencies.

All nine archived files matched their source hashes. The packaged probe reproduced all fifteen passing cases. In the sample mutation, omitting the order-stamp check failed exactly one assertion in the recovery suite. All 24 tests passed with the check restored. These repeats are excluded from the totals.

- Run the listed Jest files in small batches with `npm test -- --runInBand --watchAll=false --runTestsByPath <files>`. The [warm reconnect](../../src/lib/multiplayer/server/__tests__/ServerMatchHost.warmReconnect.test.ts), [viewer identity](../../src/lib/multiplayer/server/__tests__/ServerMatchHost.viewerHead.test.ts) and [journal recovery](../../src/lib/multiplayer/server/__tests__/journalMirrorFailClosed.sqlite.test.ts) suites are the quickest way to check the fixes.
- Follow the [offline runner instructions](../../scripts/verification/combat-reconnect/README.md) to use a reviewed copy of `tla@0.0.22`. No package installation or network access is part of the runner. The design models have no access to player data or game storage.
- Use the [Playwright checklist](../../e2e/TESTING_CHECKLIST.md) and one Chromium worker. The selected packs cover [command ordering](../../e2e/gm-two-player-authority-order.pack.spec.ts), [delivery](../../e2e/gm-two-player-exactly-once.pack.spec.ts), [privacy](../../e2e/gm-two-player-privacy.pack.spec.ts) and [rewind](../../e2e/gm-two-player-rewind.pack.spec.ts). The test-only journal setting is `MEKSTATION_E2E_COMBAT_JOURNAL_AUTHORITY_MODE`. Keep command ordering on the default setting. Run delivery and privacy under the default and enabled settings. The GM preview cases 19 and 25 require a journal. Run rewind under the default, shadow and enabled settings.

These browser runs used Next.js with webpack on Windows. A local launcher normalized the two Next.js bootstrap paths through the workspace dependency junction after confirming that both referred to the same installed files. Turbopack could not resolve that junction. The launcher and the generated Next.js test directories are outside the change.
