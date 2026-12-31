# Taking back a failed launch or generated opponent

The page gives all the creates in one attempt a fresh random UUID. Each create records that UUID and a digest of every row the new record owns in the same transaction as the record. A repeated create gets the existing record and cannot claim it.

Only the failure handler asks for cleanup. Before its first request it saves the attempt UUID under its own browser storage key. A refusal of the very first create leaves nothing to recover. Closing a page before it records failure leaves no evidence that the work failed. Successful and interrupted attempts can look identical on the server.

On a later visit or reconnect, the browser repeats only the withdrawal. A successful reply must name the same attempt before the browser removes its key. A server that has never seen the attempt can block its late arrival, but cannot clear that key. Another database can be serving the same address. If the first create never arrived anywhere, the browser can retain an unmatched key.

[The server](provisionalRecords.ts) decides once in a write transaction. It checks the saved rows and references again, taking back an encounter before its forces and a force before its pilots. It keeps edited records, records used elsewhere and forces that fought, even if someone has since deleted the finished encounter. Reusing a record id retires the old attempt. A lost reply or a second window cannot make the server reconsider what it kept.

Older pages send record ids. Those requests can withdraw only older marks without an attempt UUID. The old one-day limit on those marks never authorizes deleting a record.
