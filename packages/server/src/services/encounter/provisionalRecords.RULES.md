# Taking back a failed launch or generated opponent

The page gives all the creates in one attempt a fresh random UUID. Each create records that UUID and a digest of every row the new record owns in the same transaction as the record. A repeated create gets the existing record and cannot claim it.

The failure handler saves the attempt UUID under its own browser storage key before asking for cleanup. If the browser closes the page before the request answers, the page records the same UUID on `pagehide`. A page kept in the back/forward cache can continue and leaves no claim. Changing routes inside the app aborts outstanding requests and starts the withdrawal immediately. A late response and the abort share one withdrawal. Stop watching when the attempt ends.

If the campaign becomes read-only before the dashboard can adopt a newly created encounter, the dashboard withdraws that attempt. Reusing an encounter never grants permission to withdraw it.

An explicit refusal of the very first create leaves nothing to recover.

A crash before either handler runs or unavailable browser storage can leave the next page with no proof. Successful and interrupted attempts can look identical on the server, so the server keeps the records in that case.

On a later visit or reconnect, the browser repeats only the withdrawal. A successful reply must name the same attempt before the browser removes its key. A server that has never seen the attempt can block its late arrival, but cannot clear that key. Another database can be serving the same address. If the first create never arrived anywhere, the browser can retain an unmatched key.

[The server](provisionalRecords.ts) decides once in a write transaction. It checks the saved rows and references again, taking back an encounter before its forces and a force before its pilots. It keeps edited records, records used elsewhere and forces that fought, even if someone has since deleted the finished encounter. Reusing a record id retires the old attempt. A lost reply or a second window cannot make the server reconsider what it kept.

Older pages send record ids. Those requests can withdraw only older marks without an attempt UUID. The old one-day limit on those marks never authorizes deleting a record.

## A generated opponent that arrives late

Before sending the first request, the page [captures the encounter it shows](../../../../play/src/services/encounter/generatedOpponentTarget.ts). This covers the encounter identity, battle session, current opponent, opponent settings and map. The server [binds that choice to the new force](generatedOpponentRequest.ts) when it creates the force. It checks the current encounter inside the transaction that assigns the force. A delayed first request cannot authorize a different opponent or map. Renaming the encounter is harmless.

Assignment, map update, marking the new opponent and retiring the previous one share one transaction. A second delivery of an accepted request leaves the player's later map edits alone. Withdrawing the attempt retires its target even when the player has edited the force and gets to keep it.

An older page assigns its opponent with a separate PATCH. Its final request without an attempt ID can only acknowledge that same opponent. It cannot put a superseded force back or delete its replacement. On a stale choice the current page reloads the lists so the player sees what they would replace.
