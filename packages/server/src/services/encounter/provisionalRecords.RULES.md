# Taking back a failed launch or generated opponent

The page gives all the creates in one attempt a fresh random UUID. Each create records that UUID and a digest of every row the new record owns in the same transaction as the record. A repeated create gets the existing record and cannot claim it.

The failure handler saves the attempt UUID under its own browser storage key before asking for cleanup. If the browser closes the page before the request answers, the page records the same UUID on `pagehide`. A page kept in the back/forward cache can continue and leaves no claim. Stop watching when the attempt ends. An explicit refusal of the very first create leaves nothing to recover.

A crash before either handler runs or unavailable browser storage can leave the next page with no proof. Successful and interrupted attempts can look identical on the server, so the server keeps the records in that case.

On a later visit or reconnect, the browser repeats only the withdrawal. A successful reply must name the same attempt before the browser removes its key. A server that has never seen the attempt can block its late arrival, but cannot clear that key. Another database can be serving the same address. If the first create never arrived anywhere, the browser can retain an unmatched key.

[The server](provisionalRecords.ts) decides once in a write transaction. It checks the saved rows and references again, taking back an encounter before its forces and a force before its pilots. It keeps edited records, records used elsewhere and forces that fought, even if someone has since deleted the finished encounter. Reusing a record id retires the old attempt. A lost reply or a second window cannot make the server reconsider what it kept.

Older pages send record ids. Those requests can withdraw only older marks without an attempt UUID. The old one-day limit on those marks never authorizes deleting a record.

## A generated opponent that arrives late

In the transaction that creates the force, the server [records the target](generatedOpponentRequest.ts) of the request. The target covers the encounter and incoming force IDs, battle session, current opponent, opponent settings and map. The request that assigns the force must still match that target. Editing the encounter name is harmless. Changing the opponent or the map prevents a delayed request from overwriting the change.

Assignment, map update, marking the new opponent and retiring the previous one share one transaction. A second delivery of an accepted request leaves the player's later map edits alone. Withdrawing the attempt retires its target even when the player has edited the force and gets to keep it. Older pages send no attempt ID.
