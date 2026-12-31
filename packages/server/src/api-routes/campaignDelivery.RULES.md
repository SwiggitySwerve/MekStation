# Ordinary campaign saves and change notices

A local source window may follow the campaign it can save. During a live match only the verified host may do so. Check the same live entry and any recorded GM seat again before answering a wait. A door guest, a replica and an enrolled solo workspace receive no ordinary write proof or change notice.

Give each distinct PUT a fresh UUID. The server hashes the full plain JSON submission, including the base version, host fold and pilot awards. The accepted row version, digest, campaign, source instance and root force commit together with the row and pilots. Deleting a campaign deletes its receipts. Receipt data stays outside campaign bodies and replay history.

A GET with the same UUID and digest can prove the original write even after the row advances. An exact PUT retry at the same head returns that saved row once. A later head returns the usual stale conflict with the original accepted version in the headers. Changed input under a used ID is refused.

A window asks for changes after its last applied row version. Each wait subscribes before reading SQLite, checks again on a committed save or after 20 seconds, and returns only campaign ID, instance ID and row version when newer. Asking again with the same old cursor repeats the notice. Disconnecting clears the wait. A notification carries no campaign data and cannot prove a write.

[Receipt tests](../__tests__/api/campaigns/campaignWriteReceipts.test.ts) cover lost answers, races, rollback and reopen. [Change tests](../__tests__/api/campaigns/campaignChanges.test.ts) cover wakeups, quiet reads, access and disconnects.
