# Copied delivery verification

`verifyCopiedDelivery({ campaign?, matches?, snapshot? })` answers, for the Phase 5 staging coordinator, whether every in-flight delivery on the offline copies survives without being lost or applied twice ([records to reconcile](../../../../../docs/audits/2026-12-12-mekstation-direction.md#records-to-reconcile-before-cutover): pending publications, pending and processed outcomes, delivery cursors, private records and audit history). It returns `{ format, clean, issues, counts, tables, sqliteInventoryHash, snapshotProof, proofHash }`.

## Use

- Pass open, idle `better-sqlite3` handles on isolated copies with current migrations: the campaign database (`SQLiteService`) and the match database (`DurableMatchStore`), as separate handles. Read-only handles work. Pass a captured browser snapshot to check browser publications. Any one input is enough. Checks whose store is missing are skipped, not failed.
- It opens nothing, calls no global service, HTTP, store constructor or publisher, and writes nothing. Every SQLite statement passes the link reader's read-only guard, including the epoch owner's own `readMappings`. The test asserts both copies are byte-identical afterwards and that neither `getSQLiteService` nor `fetch` is called.
- It throws only for unusable inputs. Problems in the data become issues.

## Checks

Each code has a fixed severity. `review` codes are listed but leave `clean` true.

| Code                                         | Severity | Why it matters                                                                                                                                                                                                 |
| -------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outbox-event-missing`                       | blocking | A publication row (pending or published) whose live event is gone: a drain would send a frame the log does not hold                                                                                            |
| `outbox-event-mismatch`                      | blocking | The publication frame differs from the logged event                                                                                                                                                            |
| `outbox-receipt-mismatch`                    | blocking | No receipt of the row's command covers its sequence                                                                                                                                                            |
| `receipt-range-invalid`                      | blocking | A receipt's revisions and event count disagree                                                                                                                                                                 |
| `receipt-overlap`                            | blocking | Two live receipts claim one revision: one command applied twice                                                                                                                                                |
| `receipt-events-missing`                     | blocking | A committed revision is absent from the live log                                                                                                                                                               |
| `receipt-outbox-missing`                     | blocking | A committed revision has no publication row: no one will ever be told. Matches with no outbox rows or receipts at all (written by `createMatch`/`appendEvent`, or older stores) are counted as `legacyMatches` |
| `outcome-published-unreceived`               | blocking | A coop outcome marked published while the copy's journal holds that campaign but no inbox receipt for it                                                                                                       |
| `outcome-delivery-unverifiable`              | review   | The same, when the campaign's journal is not in the copy                                                                                                                                                       |
| `inbox-batch-missing`                        | blocking | An inbox receipt whose consequence batch is gone: a redelivery is answered "duplicate" while nothing was applied                                                                                               |
| `inbox-batch-mismatch`                       | blocking | The receipt names another campaign, stream, digest, revision range or commit range than its batch                                                                                                              |
| `cursor-ahead-of-delivery`                   | blocking | A participant cursor past the highest sequence its epoch assigned (read through `SQLiteDeliveryEpochStore.readMappings`): those events would be skipped forever                                                |
| `cursor-epoch-foreign`                       | blocking | The cursor's epoch belongs to another participant or stream                                                                                                                                                    |
| `cursor-epoch-missing`                       | review   | The cursor's epoch is not in the copy; the cursor owner treats it as foreign and the participant re-reads                                                                                                      |
| `delivery-mapping-gap`                       | blocking | An epoch's sequences are not exactly 1..n (append-only, never reused)                                                                                                                                          |
| `delivery-mapping-orphan`                    | blocking | Mappings for an epoch the copy does not hold                                                                                                                                                                   |
| `delivery-generation-behind`                 | blocking | An epoch minted at a generation its stream never reached (absent row = generation 1)                                                                                                                           |
| `private-audit-dangling`                     | blocking | A granted access-audit row names no private record. Denied rows may name refs that never existed and are kept                                                                                                  |
| `audit-range-mismatch`                       | blocking | An accepted or published action-audit row differs from its journal batch in stream or revision range                                                                                                           |
| `audit-command-unresolved`                   | review   | Such a row's command is in no journal batch and no match receipt (live or superseded)                                                                                                                          |
| `private-record-command-unresolved`          | review   | A private record's command is in no audit row, journal batch or match receipt                                                                                                                                  |
| `browser-snapshot-refused`                   | blocking | The snapshot fails its format or proofs (`buildBrowserInventory`)                                                                                                                                              |
| `browser-publication-log-missing`            | blocking | A pending publication with no event records: recovery can never redeliver it. Purge removes both together, so this is loss                                                                                     |
| `browser-publication-acknowledged-unapplied` | blocking | Acknowledged, but no browser or SQLite ledger of its existing campaign lists the match pending or processed: consumed, then lost                                                                               |
| `browser-publication-campaign-absent`        | review   | The publication's campaign (from its opening's `config.campaignId`) is in no store                                                                                                                             |

Valid states that stay clean and are counted: pending and published publication rows interleaved (a drain marks only what it sent), rows a rewind moved to `mp_*_superseded`, legacy matches, outcomes received but not yet marked (`outcomesReceivedAwaitingMark`, a retry is a no-op), pending outcomes not yet received, pending browser publications a ledger already holds (`pendingAlreadyApplied`, recovery deduplicates), and skirmish publications with no campaign.

## Not repeated here

- Outbox-to-inbox joins, outcome version conflicts, battles claimed by several campaigns and unparseable outcome rows: `inventorySqliteLinks` (`battleLinks`). Its campaign identities (pending and processed ledgers) are reused for the browser check and its hash is part of the proof.
- Terminal-event mismatch inside a present browser log, unverified browser items and a match both pending and processed in one browser campaign: `buildBrowserInventory`. The same across stores: `reconcileBrowserLinks` (`outcome-conflict`).
- Log integrity, replay and continuation of hosted and browser matches: `inspectSqliteHistories`, `verifyHostedContinuations`, `verifyBrowserContinuations`.

## Proof hash

`sha256Hex(canonicalJson(...))` of every other field: the sorted issues, counts, the digests of every table read in full (equal to the copy inventory for the same snapshot), the link inventory hash and the snapshot proof. No event body, outcome, private payload, principal, grant or reason text is copied. Issue details hold field names, sequences and counts. Ids are match, outcome, epoch and command ids. Row refs are the copy owner's `{ store, table, key, rowHash }`; a `private_record` key is its opaque ref, which the schema defines as a payload-free handle.

An independent restore proves the same hash: the test copies both stores with `createSqliteCopyRun`, restores them with `restoreSqliteCopyRun` (no differences), and verifies the restored files.

## Limits

- Viewer delivery rows (`mp_viewer_delivery`, `_ack`) are not checked: the match store treats them as disposable resume data and a rewind deletes them.
- `published_receipt_id` on action audit is not resolved, and match-stream audit ranges are matched by command only, because their revision numbering is not pinned by an owner.
- Cursor, epoch and access-audit fixtures are inserted rows, because their live writers need a verified viewer. Mappings, receipts, outboxes, inbox receipts, private records and action audit are written by their owners.
- Correction sagas that move an outcome to a higher version are not judged here; the link inventory reports a version difference as a conflict.
