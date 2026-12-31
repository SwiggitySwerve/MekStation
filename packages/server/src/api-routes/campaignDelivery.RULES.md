# Ordinary campaign saves and change notices

Only one session may host a campaign. Repair waits for any start or active
session to finish. Replacing a stored session gives a reconnect already
rebuilding it priority. The host serializes closing with mission launch.
Keep the session while a battle is running or a usable result still needs
recording, even if its invitation expired. A retry counts the result and
pilot experience once before allowing a replacement. A failed read, a
newer save or a journal disagreement keeps the result waiting.

The host may end a room when the campaign record or history is confirmed
damaged. This includes a successful read that finds no history at all
for a campaign that had a journal. A failed read keeps the room open.
Repair uses the last readable save to make a new campaign. It
leaves the damaged one and its battles intact. A damaged signed record or
an unreadable battle event or header also permits End unless a corrected
outcome is waiting. A restart must still count that correction even when
the ending is unreadable or missing. A closed battle with no ending and
no correction gives no rewards. If the record is restored before End, the result
counts as usual. An ended room never settles it later.

After a failed attachment, ask the server to close the room only if it is
unused. The server checks connections, pending joins, guests, battles and
the saved campaign before closing. An explicit End is a separate request.
Check the stored end marker before attaching a room, including on the
first save. If the room ends or its end is being written while the save
waits, refuse the attachment at the write. A stale save still gets a
conflict. A campaign that already names that room may keep it until the
host removes it.

For a new room with durable storage, save `coopOpensWithSeat` on the match.
Check the roster and the opening record before granting any rights. Bind the
GM and claim the forces in one transaction when the host is ready. A restart
may reopen the room only if the GM seat was recorded for that session.
Later revocation leaves that history intact and still denies the revoked
player access. A room made before this marker keeps its old opening rules.

Ordinary creation and adoption take the campaign's turn after earlier host writes finish. With journal authority enabled, the source records the row, the opening snapshot and its marker together. An interrupted import with only its original opening entry can continue from a new checkpoint. Keep the original entry.

When an older room reopens, use the verified journal if it exists. Before starting one from a local save, make a backup. If there are unmarked orders the save might lack, keep both histories and stop co-op. Report the reason to the affected room and stop both socket and page retries. Another room must never inherit that message.

An old room can open from the browser before the server has a campaign
record. On the live host's first save, commit the record, checkpoint and
marker together so the next guest order updates the same balance. Apply
only changes to money and dates after the last order the save includes
(`foldSequence`). Refuse a position past the end of the verified log.
If the log is damaged or has orders but the save names
no position, keep the first copy separate. Neither history can replace
the other safely, so close the room in the same turn, with the reason, before
an order can follow. Do not mark it as ended: reopening is refused as above.
The save that decides this says so in its answer
(`X-Campaign-Apart-From-Log`), without reading the log again after the commit.
A read, a repeated save or a stale one says it of the stored row, by the same
check that refuses to open the room, to whoever may save the campaign. The
host's page then puts nothing from that room on the campaign, however late it
arrives.

`X-Campaign-Without-Log` only says that a campaign can still get a log. An old
room that reopens adds one, so an answer from just before can arrive after the
page connected. It never keeps the room off the campaign.

A local source window may follow the campaign it can save, from the answer to its adoption or first save on. During a live match only the verified host may do so. Check the same live entry and any recorded GM seat again before answering a wait. A door guest, a replica and an enrolled solo workspace receive no ordinary write proof or change notice.

Give each distinct PUT a fresh UUID. The server hashes the full plain JSON submission, including the base version, host fold and pilot awards. The accepted row version, digest, campaign, source instance and root force commit together with the row and pilots. Deleting a campaign deletes its receipts. Receipt data stays outside campaign bodies and replay history.

A GET with the same UUID and digest can prove the original write even after the row advances. An exact PUT retry at the same head returns that saved row once. A later head returns the usual stale conflict with the original accepted version in the headers. Changed input under a used ID is refused.

A copy of a save that is still being decided waits for that decision. The same campaign, instance, ID and digest share it across all module copies of one server process. Each copy proves its own sender before the wait and goes through every check again after it, so it reads the receipt or repeats a refusal only for the same session and the same stored row. A copy whose session changed is refused. A check that waited never refuses a row that has moved since: the save, with or without an ID, starts over against the current row. Two server processes on one database do not share a wait, but the row check and the receipt still stop a second write or a refusal after the commit.

The first save of a campaign names its rule receipt after its own ID, which a deletion leaves behind. A late copy of that save is refused as `campaign-deleted` and stores nothing. A new ID, or none, creates the campaign again as before. A repeat creation of an ID that was used before leaves no such mark, so a copy of that one can still bring it back after another deletion.

A window asks for changes after its last applied row version. Each wait subscribes before reading SQLite, checks again on a committed save or after 20 seconds, and returns only campaign ID, instance ID and row version when newer. Asking again with the same old cursor repeats the notice. Disconnecting clears the wait. A notification carries no campaign data and cannot prove a write.

A hire or contract acceptance checks the command ID inside the transaction that consumes the offer. If another copy has already committed, the [command pipeline](../lib/campaign/authority/campaignCommandPipeline.ts) checks the campaign, author and recorded work before answering. A matching retry gets the original acknowledgement even though the offer is gone. The pipeline rejects a different request under the same ID when the receipt holds a fingerprint. Older receipts without one can prove only the campaign, author and ID. The pipeline acknowledges that match without applying a second order.

The source row writer wakes waiting windows after the outer SQLite transaction commits. This includes co-op checkpoints, commands that update the saved row and deletion. Rolled-back work and replaying an unchanged record stay quiet. On shutdown the server ends idle waits with 503 so they can resume from the same cursor. It still waits for active commands to finish.

[Receipt tests](../__tests__/api/campaigns/campaignWriteReceipts.test.ts) cover lost answers, races, waiting copies, deletion, rollback and reopen. [Change tests](../__tests__/api/campaigns/campaignChanges.test.ts) cover wakeups, quiet reads, access and disconnects. [Writer tests](../__tests__/api/campaigns/campaignRecordNotices.test.ts) and [server tests](../__tests__/api/campaigns/campaignChangesServer.test.ts) cover other writers and shutdown.

While a room is open, an answer to its game master with a record names the last
number of the log (`x-mekstation-campaign-log-head`), read after the record.
Only the current game master may see it. Recheck the room after reading its
position, before offering the position or further updates. If the room has
closed, refuse a retry. A save already committed stays saved.
