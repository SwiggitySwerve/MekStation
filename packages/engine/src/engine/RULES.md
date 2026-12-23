# Local battle dice and AI decisions

@spec openspec/specs/game-session-management/spec.md

[`GameEngine.createInteractiveSession`](GameEngine.ts) gives a local battle separate dice and AI decision streams initialized from the recorded seed. This covers ordinary campaign encounters, Quick Game, skirmish and spectator play. Hosted matches, solo operations, simulations and scratch decisions have their own recording paths.

## Recording

For new local games, [createLiveBattleEngine](createLiveBattleEngine.ts) enables alternating turns in skirmish, Quick Game, encounter, campaign fast-forward and demo recordings. The same setup drives manual play and auto-resolve. Recovery uses the release and turn order recorded in the opening.

@spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md

After `GameCreated` and `GameStarted`, the [recorder](InteractiveSession.localRandom.ts) marks the first event of each local batch before persistence, including batches that consumed no random numbers.

- `aiDraws` identifies a local batch and records the total AI draws through that batch.
- `diceDraws` records the cumulative number of dice consumed.
- `localBatchSize` counts the events in the batch, including its first event.
- `rolls` holds this batch's dice in order when it rolled any. `MotiveDamaged` retains its intrinsic damage dice inside the attack batch. The recorder never replaces those rolls.

The live session and its phase events keep the same marked events as storage. A refused validated command returns its dice. On a stale write the recorder restores earlier marks by event identity. [An owned append](../utils/gameplay/gameSessionEvents.ts) or a suffix edit can carry forward [proof of an unchanged prefix](../utils/gameplay/gameState/foldRevision.ts). An edited declaration keeps a proof only when every event it covers precedes the first edit. A newly assembled array needs verification even if the last event matches. The proof lives in memory and adds no serialized fields.

Stored-image readers check local evidence separately from strict event schemas. Hosted broadcasts refuse local marks.

## Resuming

Browser recovery checks the opening before resolving units. [`InteractiveSession.fromLocalSessionWithUnits`](InteractiveSession.ts) restores both streams and keeps recording. For current openings, `fromHydratedSession` and `fromSession` require an explicit roller to roll dice. A projection can still read the log without one. Historical logs retain their compatibility path.

[`recoverLocalBattleRandom`](../simulation/core/recoverLocalBattleRandom.ts) resumes at the last complete batch. It raises `LocalBattleRandomError` for any of the following.

- A missing launch pair, rules or seed, a peer connection or a server intent stamp.
- Missing, overlapping, malformed or incomplete batches, decreasing AI counts or a cumulative dice count that disagrees with the rolls.
- Unexpected dice outside a batch, initiative with fewer than four dice, rolls the seed did not produce or positions that cannot be represented exactly.

## Limits

Anyone who knows the seed can construct consistent dice evidence. The reader checks AI draw counts for safe integers and order only. Removing an entire final batch leaves a valid earlier boundary unless another record proves a later head. Draws without an event are reflected in the next recorded batch. A reload before that batch resumes before those draws. The first batch includes any initial AI offset.

See [reload continuation](__tests__/InteractiveSession.localRandomResume.test.ts), [invalid evidence](__tests__/InteractiveSession.localRandomEvidence.test.ts) and [stale writes and prefix work](__tests__/InteractiveSession.localRandom.perf.test.ts).
