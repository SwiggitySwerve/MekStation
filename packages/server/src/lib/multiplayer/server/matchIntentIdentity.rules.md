# Hosted combat orders and recovery

[Admission](matchIntentIdentity.ts) decides whether a human combat request is new, already committed or refused. [The match host](ServerMatchHost.ts) serializes commands, joins and history changes. Lobby messages and generated opponent commands have separate handlers.

## Which history the player saw

[The viewer head](matchViewerHead.ts) pairs an opaque generation with the last contiguous delivery number for a single seat. The empty cursor is `-1`. A sealed declaration consumes no delivery number for a player who cannot see it. A generation identifies the match, seat and immutable branch. It grants no authority.

1. The server verifies socket identity, membership, permission to act and the branch the host serves. It applies the connection rate limit.
2. On journal-authoritative and rewound histories the client quotes the generation, delivery cursor and order id. The server checks the generation before looking for a receipt. Clients on an unrewound legacy host can still omit the head.
3. A live receipt can answer an exact retry even after the cursor, active unit or phase changes. The server compares the match, actor, branch, id and canonical intent, including kind and payload. It ignores the socket, transmission time and cursor. Conflicting requests get `INVALID_INTENT`. If an old receipt lacks request identity, a same-actor retry receives `DUPLICATE_INTENT` and the player can resync to see the committed events. Legacy dispatch keeps its duplicate refusal.
4. For a new order the cursor must equal the last delivery issued to that viewer. Archived ids are stale even with a current head. The journal also reserves server commands and checks for another match's claim on the id. The SQLite transaction repeats the ownership check before writing.
5. The host validates the new action against current game rules. An action producing no event is refused. A stale order gets a private `STALE_BRANCH` and a resync instruction. The next authorized replay supplies the new viewer head.

[The client](../../../../../play/src/lib/multiplayer/client.ts) remembers unanswered battle orders in their original tab. After replay it sends a read-only `OrderInquiry` for each unsettled id. [The host](orderStatus.ts) checks the authenticated player's live receipt and recorded events, including decisions that refused an attack. A rewind can keep an order in the active prefix. Only an archived receipt belonging to that player identifies an undone order. An unknown id or a lost pre-commit refusal, including a rate limit, calls for a fresh order. Without authoritative evidence the host reports an unconfirmed outcome. The private reply carries no history position or other player's activity.

The host omits inquiries from socket logs. An inquiry without a reply gets one read-only retry on the next heartbeat. A second missed reply releases the queue with an unconfirmed answer. A later definitive answer replaces that notice in place until dismissal. When two players end the same phase, the second press receives a private acknowledgement without a second command. The tab retains that acknowledgement on the same history and checks the order again after a rewind. An absent receipt for a concession vote or an active decision routed through the lobby also means unconfirmed. These decisions can persist outside the journal. A failed shot resolved during End Phase belongs to an earlier declaration and cannot refuse the phase advance.

Only lobby setup can be retried at replay end. The client never resubmits an unanswered battle decision. A host-confirmed commit awaiting publication keeps its exact heartbeat retry across a reconnect on the same history. An unconfirmed status or a timeout cannot cancel it. A definitive answer or a history replacement stops the retry. A fresh page retains only the read-only inquiry.

## If persistence is interrupted

[The durable store](DurableMatchStore.ts) commits the match events, receipt and outbox together. The journal lives in a separate SQLite file. The two writes can finish at different times.

| Interruption                                                                                 | Recovery                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The match transaction fails                                                                  | Return `STORE_FAILURE` without an automatic retry. The engine and viewers stay at the old head. A later submission is a new decision.                                                                |
| The transaction commits and the journal is temporarily unavailable                           | Send only the author `retry-committed-order`. Keep the exact envelope pending. Retry on a server heartbeat after catch-up. A temporary pause, rebuild or rate limit preserves this state.            |
| The author disconnects during that gap                                                       | The host retries the saved batch on its own. A fresh decision waits for adoption. Replays stop at the applied head. No private reply goes to another seat.                                           |
| The journal is complete and the reply was lost                                               | Verify the stored receipt and range, resume only outstanding publications and acknowledge the exact retry. Never rerun the decision or rewind a newer live state.                                    |
| The mirror reports an explicit conflict, or a stored range, branch or digest is inconsistent | Withhold success and preserve the records for investigation. A confirmed commit followed by a conflict blocks new decisions and tells the author to verify history. No automatic retry is requested. |

[Journal recovery](ServerMatchHostJournalAuthority.ts) verifies the event fingerprint, contiguous range and retained post-state digest. It adopts only the next missing batch, using the live dice source. The outbox goes through the usual audience checks. A later replay covers a lost broadcast.

After a command commits, [the host](ServerMatchHost.ts) keeps both the order and its receipt until it can apply the saved events. An author who receives a retry request repeats the order on each heartbeat. The host waits at most one heartbeat timeout for that repeat. A disconnect, another command or a server order starts the host's own retry sooner. The first retry waits 250 ms. Further waits double up to 10 s.

An order can reach the live battle on its first try and still fail to reach players. If sending or marking delivery fails, the host retries from the outbox even when the caller handled the error. It sends older events before deciding another order. Only viewers missing a frame receive it on retry. In a battle without a journal the same holds for players' orders, which stay on the older path once the older events are out.

The computer plays on after its saved order reaches the live battle and delivery succeeds, or a rewind removes the order. A different computer fault still needs a player to return. A handover takes effect once on adoption. After a delivery retry succeeds, the host checks which seats it still awaits, even if the handover already took effect. It announces a resume only when the pause has lifted. A player order or mission forfeit in a battle begun before the journal stays staged through the save. A refused batch restores the live session, dice and cursor. A terminal batch stores the campaign result beside the ending. Only that row can announce the result, after the events go out. A late send or a restart uses that same row. If a listener accepts the result but saving the notification time fails, this host repeats only the write. After a restart the campaign must still recognize a repeated battle result. A notification time alone does not confirm that every listener applied it. A store that can only append individual events cannot offer this atomicity and closes after a failed append.

[Settlement](settleCoopBattle.ts) first tries to apply any held order. If the order still cannot be applied, settlement waits for another request. It never simulates from an earlier state. An order that commits during shutdown also blocks settlement until a host reopens the saved history.

If live application disagrees with the receipt, the host withholds the publication and checks a fresh rebuild against the saved batch and digest. A failed rebuild leaves the previous live head in place. A successful rebuild still has a pending publication. Before releasing it, a later request verifies that exact receipt and the already rebuilt state without folding the batch again. [SQLite fault tests](./__tests__/journalMirrorFailClosed.sqlite.test.ts) cover both fresh commits and a mismatch during outage recovery.

If the membership service is temporarily unavailable, a journal host returns a private `INTERNAL_ERROR` with `retry-pending-admission`. This tells the client nothing about a seat or a receipt. Only an order already confirmed as committed keeps its automatic retry.

### Delivery to several connections

Every connected tab entitled to the same reveal receives it once. The server assigns one delivery number per seat and uses it for every connection in the current broadcast. When resuming a publication, the server skips seats that had already received a delivery number before this broadcast. A viewer without access consumes no number.

## Receipt compatibility

The [rewind boundary](history/CombatRewindBoundary.ts) checks authority first through its callers. A campaign inbox receipt closes combat-only rewind, including legacy delivery under the match id. Completion also closes rewind. Both checks run before preview or commit, and again before branch activation. The final inbox read shares the journal activation transaction. The match status is refreshed from a separate database immediately beforehand.

An active match can have a committed ending awaiting journal publication. If a rewind removes that ending before campaign delivery, [the match store](DurableMatchStore.supersede.ts) archives the outcome alongside the cut events and receipts. The archive preserves the payload, notification timestamp, cut sequence and time. Only a new terminal command can fill the vacated live slot. A cut that retains the ending leaves the result in place.

The [receipt schema](DurableMatchStore.commandReceipts.ts) adds nullable `intent_fingerprint` and `served_branch_id` to live and archived rows. Each missing column is added independently. Earlier rows still read in their original shape. Only a receipt that names the activated branch can extend that replacement during recovery. The stored event payloads and game digests keep their existing formats.

The [warm client](./__tests__/ServerMatchHost.warmReconnect.test.ts), [restart](./__tests__/ServerMatchHost.generationRecovery.test.ts), [outage](./__tests__/ServerMatchHost.journalPublicationRecovery.test.ts), [sealed weapon](./__tests__/ServerMatchHost.viewerHeadSealed.test.ts) and [socket](./__tests__/combatReconnectSocket.test.ts) suites exercise these rules.
