# GM Two-Player Campaign

## Multiplayer Availability

<!-- multiplayer:hosted:start -->

**Hosted Matches: Preview**

Hosted matches may stop before the battle ends.

<!-- multiplayer:hosted:end -->

<!-- multiplayer:coop:start -->

**Co-op Campaigns: Preview**

Co-op missions may fail to launch or record results. Co-op changes can be lost, even after a save or reload, so check results before advancing the day.

<!-- multiplayer:coop:end -->

<!-- multiplayer:p2p:start -->

**Peer-to-Peer Matches: Preview**

Peer-to-peer lobbies can't connect because the connection service they use is unavailable. Battles also do not yet stay in sync between two players.

<!-- multiplayer:p2p:end -->

How the live GM plus two tactical-player campaign session behaves, and how to test a change to it.

A session has one GM who does not play and exactly two tactical seats.

## Authority

An accepted command is durable before any client is told it committed. The match store writes command identity, events, recipient-neutral outbox rows, the command receipt, and the stream head in one SQLite transaction. A crash at a mid-batch event insert, outbox insert, or head update rolls the whole batch back. A retry of the same command identity returns the existing receipt and does not append again.

The journal uses a monotonic authority sequence. Players do not receive that number as a public cursor.

Source: `packages/server/src/lib/multiplayer/server/DurableMatchStore.ts` (`appendCommandBatch`); `e2e/gm-two-player-authority-order.pack.spec.ts` (E2E-04).

## Delivery

Delivery is a per-viewer, gapless sequence assigned at send time (`packages/play/src/lib/multiplayer/server/projection/ViewerDeliveryCursors.ts`). A frame that fog or the publication boundary withholds never consumes a delivery number. A failed send does consume one, so a hole is a real loss rather than a concealed event.

Clients acknowledge only after the projected reducer applies (`packages/play/src/lib/multiplayer/__tests__/client.test.ts`). The durable receipt is `IViewerDeliveryAcknowledgement` (`packages/play/src/lib/multiplayer/server/IMatchStore.ts`). Campaign sockets ack applied `CampaignEvent` frames with `CampaignAck` (`packages/server/src/lib/multiplayer/server/bindCampaignSyncConnection.ts`).

A hole in delivery is the resync signal. The client re-sends `SessionJoin` with its last contiguous delivery cursor; the server replays that viewer's missed tail. A hole in the authority sequence is not a gap — under fog it usually means the viewer was never allowed to see that event.

There is no `MAX_VIEWER_UNACKED` constant on this tree (`packages/play/src/lib/multiplayer/server/projection/ViewerDeliveryCursors.ts`). The live bound is `MAX_BUFFERED_BYTES` = 1,048,576 on `ws.bufferedAmount` (`packages/server/src/lib/multiplayer/server/ServerMatchBroadcaster.ts`). A socket past that cap is marked behind, skipped for further live frames, and stays behind after the buffer drains so a mid-stream resume cannot punch a hole. The client reconnects and replays from its cursor. `bufferedAmount` is the Node pending-write backlog, not bytes the browser has not consumed. There is no limit yet on frames a viewer has not acknowledged.

## Membership, reauthentication, and host loss

Membership is a durable row, not the invite code. Binders register a socket as a fan-out target only after authenticated membership. A returning member joins by membership; the room code is the newcomer invite and can expire without locking out people already admitted. Revocation is a timestamp, never a delete.

Cold reauthentication uses account/vault identity plus that durable row and mints a scoped session token that never appears in a URL (`e2e/gm-two-player-token.pack.spec.ts` E2E-16). A mismatched player id is refused before payload disclosure.

When the last GM connection drops, the campaign session pauses. Nobody is promoted. A connected guest is told so, and a proposal the server turned away meanwhile is sent again when the GM is back (`noteGmDisconnected`, `packages/play/src/lib/multiplayer/server/CampaignSyncSession.ts`). Only the same reauthenticated GM can resume. Participant removal is a host-only audited command.

## Rewind boundary

Preview is a non-mutating consult. `previewGmCombatRewind` writes no journal, branch, head, lease, manifest, or checkpoint row. After a successful preview the route stores one server-only GM review record (`GmPrivatePreviewRecordWriter`); refusals store nothing; players never see that record.

Commit activates a candidate branch through the branches store: fence, cut at `targetRevision`, verify, seal impact, then `activateCandidateBranch` (`packages/server/src/lib/multiplayer/server/history/GmCombatRewindCommit.ts`; `packages/server/src/lib/events/journal/EventHistoryActivation.ts`). Prior history is not deleted. A rewind change must not patch current state or delete tail events.

Combat-only rewind stops when a campaign receipt exists. The commit module reads `campaign_combat_outcome_inbox` before any write and refuses `campaign-receipt-delivered` (409); preview answers the same reason. Correcting a battle the campaign already counted is a separate command with a higher `outcomeVersion`. It is not finished ([Open Work](../OPEN-WORK.md), "Correct a battle that already counted").

History HTTP bodies carry a sibling `lineage` block (`packages/play/src/lib/multiplayer/server/history/ViewerHistoryLineage.ts`). A player sees the same transition ids, cutoff, and actor role as the GM, without `reason` or `createdBy`, and only their own projection artifacts. The GM projection includes reason and createdBy.

## Recovery and quarantine

A match whose history cannot be rebuilt returns typed `blocked` with no host registered and no partial session published. One blocked match does not stop the recovery sweep.

Quarantine is derived, not stored. `detectAuthorityCorruption` runs before the fold: sequence-gap, broken-lineage, duplicate-receipt, and missing-digest each produce a blocked verdict. The registry is keyed `{authorityType, authorityId}` so a corrupt session cannot take a healthy one down. There is no quarantine table; every boot sweep re-derives the verdict (`packages/play/src/lib/events/checkpoints/AuthorityQuarantine.ts`).

## Evidence a run leaves

Live packs live under `e2e/` and are invoked as `npm run verify:qc:gm-two-player-campaign -- --group=<name>` (`package.json`; `scripts/qc/run-gm-two-player-campaign.mjs`). The group catalog is `GROUP_CATALOG` in `scripts/qc/gm-two-player-campaign-core.cjs`.

Each Playwright run owns `.sisyphus/e2e-runtime/<run-id>/` (`playwright.config.ts`). Match evidence is `multiplayer-matches.db` in that directory (`e2e/helpers/matchAuthorityEvidence.ts`). Readers open a dedicated connection with `readonly: true, fileMustExist: true` and import nothing from the production store (`e2e/fixtures/sqliteEvidenceReader.ts`). A missing file throws `EVIDENCE_DB_MISSING` instead of creating an empty database.

Row titles carry `@E2E-NN` tags (for example `@E2E-04` in `e2e/gm-two-player-authority-order.pack.spec.ts`). Grep selection is the title tag.

## Performance budgets

Controlled fixture (`packages/play/src/lib/multiplayer/performance/controlledLoopbackFixture.ts`): 20 warm-up commands excluded from percentiles, at least 200 measured commands, nearest-rank percentiles, 100-event replay chunks and a 256-envelope queue bound. Byte maxima, browser heap and server RSS/heap growth remain archived advisory observations; their magnitude does not fail acceptance. Product backpressure thresholds remain unchanged. Production viewer-admission tests and the tactical backpressure pack prove that slow-viewer issuance stops at the high-water mark, healthy viewers progress, and acknowledgements/rejoin replay allow convergence. These proofs do not establish the absence of every memory leak or bound total campaign-channel heap. The owner approved this contract.

Gates: p95 accepted-command-to-eligible-render ≤ 250 ms; p99 ≤ 750 ms; 1,000-event cold catch-up ≤ 2,000 ms on `ControlledLoopbackPerformanceRunner:controlled-loopback-local`. The 2,000 ms Playwright wait is `functionalWaitMs` only.

The probe is e2e-guarded `GET /api/e2e/performance-probe` (404 outside e2e mode or without the run token). Pack: `e2e/gm-two-player-performance.pack.spec.ts` (`@E2E-71` `@E2E-72` `@E2E-73`). Group `performance` is registered separately so it is not folded into `smoke` (`scripts/qc/gm-two-player-campaign-core.cjs`). The run of ten scenarios in a row is still open ([Open Work](../OPEN-WORK.md)).

## Smoke groups

`fixture-smoke` checks the test setup, `membership-smoke` the GM and player seats, and `smoke` the finished groups together. Dropping a spec from `smoke` turns `scripts/__tests__/gm-two-player-campaign-qc.test.ts` red. The Nightly Validation workflow, started by hand, runs every browser test. Before merging a change here, run the smallest group that covers it: `fixture-smoke`, `membership-smoke`, `smoke`, or the pack of that area.

## Adding a row, a group, and a pin

1. Write the Playwright test with the scenario ID in the title and the `@E2E-NN` tag beside the pack tag. The scenarios are in [the acceptance scenarios](../../e2e/gm-two-player-acceptance-scenarios.md). When a scenario gains its first test, take it off the not-built list in `scripts/qc/gm-two-player-acceptance-gates.cjs`.
2. In `scripts/qc/gm-two-player-campaign-core.cjs`, register the group in `GROUP_CATALOG` (`name:owner`) and add a `SPEC_BY_GROUP` line that names the spec file. If any row kills the server process, add the group to `RESPAWNING_GROUPS`, so that it runs behind `scripts/e2e/relaunching-server.mjs` instead of `node server.js`.
3. Pin the plan in `scripts/__tests__/gm-two-player-campaign-qc.test.ts`: catalog key order, spec path, `--workers=1` and the server command. Without the pin a missing catalog key is a silent skip.
4. If the group belongs in `smoke`, add its spec to the `smoke` list too.

Run one live group at a time when you start Playwright directly, because it then uses the app's port 3600. The group runner derives its own port from the run ID and stops with `PORT_IN_USE` if it is taken. A catalog name with no `SPEC_BY_GROUP` line must keep throwing `NOT_IMPLEMENTED`.

Read proof through `e2e/fixtures/sqliteEvidenceReader.ts`, never through `DurableMatchStore`: the store creates a missing database and runs migrations on it.

## Checks that must be able to fail

A green run alone proves little. Each of these planted faults must turn a test red: moving the outbox insert out of the batch transaction; digesting events without fog state; dropping Player 2 from an audience digest; a p95 gate that compares against the p99 budget; a performance gate that reads an earlier run's archive; dropping a spec from `smoke`.
