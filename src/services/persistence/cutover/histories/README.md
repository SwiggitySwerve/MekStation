# SQLite history inspection

`inspectSqliteHistories({ campaign?, matches? })` reports, for the Phase 5 staging coordinator, whether each copied history can be reviewed and whether it can be continued ([records to reconcile](../../../../../docs/audits/2026-12-12-mekstation-direction.md#records-to-reconcile-before-cutover)). The [copy owner](../sqlite/README.md) proves bytes and tables, and the [link inventory](../links/README.md) proves links between records. This folder proves the histories themselves.

## Use

- Pass open, idle `better-sqlite3` handles on isolated copies with current migrations. Read-only handles work. Give the campaign database (`SQLiteService`) and the match database (`DurableMatchStore`) separate handles. Either may be omitted.
- The function is async, opens nothing and changes no global state. Its own reads go through the link reader's read-only guard. The owners it calls only read. It writes nothing and runs no checkpoint.
- It throws only for unusable handles. Problems in the data become issues.

## What is verified, and by which owner

| History                                       | Reviewable when                                                                                                                                                                                                                                                                                                                                                                                | Resumable when                                                                                                                                    |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Journal stream (`journal-stream:<type>/<id>`) | `openVerifiedSQLiteEventJournal` accepts the whole journal, the effective head is valid, and `resolveBranchPath` plus `materializeBranchPath` verify every branch, including rewind candidates, through `campaignBranchSegmentReader`                                                                                                                                                          | Reviewable, with a materialized effective branch                                                                                                  |
| Hosted match (`hosted-match:match/<id>`)      | Metadata names its own row, the live log parses, row and event sequences agree, the original envelopes have the expected identity and consecutive sequences, the host-restart `gateReplaySurfaceHistory` accepts it, and `hydrateGameSessionFromEvents` folds it. When the campaign handle holds an effective live-path branch for the match, the match store's own segment reader verifies it | Reviewable, stored as `active`, not ended by the fold, and the opening records its rules (`battleContinuationRules`)                              |
| Solo battle (`solo-battle:match/<id>`)        | `readCampaignBattleRecord` accepts the digest and sequence, and the opening names the row's match, campaign and encounter                                                                                                                                                                                                                                                                      | Reviewable, unfinished, launched encounter, rules recorded, and `recoverCampaignBattle` replays the accepted commands to the same digest and dice |

The engine reconstructs completion from events. A completed solo battle must also yield `campaignOutcome`. The [same encounter check as live recovery](../../../../lib/campaign/battle/soloEncounterLink.ts) applies before and after settlement. A missing encounter row is allowed only after completion. A present row must name the recorded match. A missing or different match ID raises `linkage-mismatch` and prevents review and continuation. A conflicting status raises `status-disagrees-with-events`. An unfinished battle also needs successful recovery and settlement checks.

## Replica journals

The [journal reader](journalHistories.ts) uses the replica owner's item and committed-rules keys. A rules stream needs a corresponding item stream. A missing item stream, malformed grant suffix or ambiguous grant identity raises `linkage-mismatch`. The private history still identifies its stream. The rehearsal names the affected campaign when its ID can be read safely. Otherwise it reports only the stream class, keeping grant IDs out of the summary.

If verification fails, the reader also checks for streams named only by batches, correction leases or artifact manifests. A rejected journal with no surviving stream still raises `journal-unverified`.

## Hosted match identity

New hosted events carry the server match ID from the opening onward. The [history reader](hostedHistories.ts) validates that ID and every sequence in place. An older host could create its own version 4 session UUID and start using the server match ID on restart. For historical producers only, the opening and game start may share that UUID if no other match or opening claims it. From the third event onward the ID may change once to this match's own ID. An early switch, a second switch or a foreign ID blocks inspection. The reader preserves the stored bytes. This allowance for review gives no permission to continue an active battle with unproven rules.

## Solo operations and settlement

[Operation inspection](soloOperationReviews.ts) reads open `solo_operation_reviews` and workspace bindings through their owners. It joins `campaigns`, `solo_battles` and `solo_battle_receipts` by campaign, launch and match. An unlaunched review may still be cancelled even if its encounter disappeared. A legacy campaign with no workspace can settle without a review.

| Blocking issue            | What to check                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| `operation-unreadable`    | The operation reader cannot decode the open review.                                                      |
| `operation-missing`       | An unsettled workspace battle has no open review for that launch.                                        |
| `operation-mismatch`      | The encounter, active mission or workspace owner disagrees, or a settled review is open again.           |
| `settlement-mismatch`     | The stored owner, battle digest, applied history, receipt, original participants or result disagree.     |
| `deployment-mismatch`     | The unsettled battle no longer matches the deployed roster, starting condition or assigned construction. |
| `pilot-career-unreadable` | A player pilot required by settlement has no readable career.                                            |
| `pilot-career-credited`   | A career already credits an unsettled battle.                                                            |

[Settlement inspection](soloSettlementEvidence.ts) compares a settled receipt to its own battle because the roster and careers can change later. For unsettled battles it calls the settlement owners for [designs](../../../../lib/campaign/battle/soloSettlementDesign.ts) and [deployment](../../../../lib/campaign/battle/planSoloSettlement.ts). [Career inspection](soloPilotCareers.ts) reads the pilots needed to credit that battle. Inspection does not play turns, write a result or guarantee a future write will succeed.

A review with no battle uses `solo-operation:campaign/<id>` in `issues` and `blocked`. It has no corresponding entry in `histories`.

## Report

- `histories[]` is sorted by `id`, which is stable across copies. Each history lists the row refs it lives in, using the copy owner's `{ store, table, key, rowHash }`, plus `eventCount`, `eventsSha256`, the owner's `headDigest`, branches, supersessions and superseded event rows.
- `tables[]` holds the digests of tables read in full and equals the copy inventory for the same snapshot.
- `issues[]` have a fixed severity per code. `provenance-missing` and `rewound-branch-unverified` are `review`. Every other code is `blocking`. `blocked[]` lists histories with a blocking issue. `clean` means none were found. `reportHash` covers the rest of the report.
- No event body, opening, seed, command, save, owner id, fingerprint or credential is copied. `launch_id` appears only inside the `solo_battles` row key, as it does in the copy inventory. Issue details name ids, fields and owner refusals.

## Limits

- [Rewind inspection](hostedRewind.ts) proves the journal path against the live log event by event. The [shared ancestry check](../../../../lib/multiplayer/server/matchSupersessionChain.ts) starts with a live branch at generation 1. Each replacement must be its direct child, advance by one generation and lead to the effective head. The superseded event rows must exactly match the discarded tails. Only the effective line is played.
- A missing first generation, an unexplained tail or a committed rewind awaiting a write to trim the log gives `rewound-branch-unverified`. Standalone inspection reports this for review. The [integrated rehearsal](../rehearsal/README.md) blocks every unresolved rewind, even for a completed match.
- The hosted `resumable` field describes the fold and recorded rules. The separate continuation check below needs to pass too. A completed match without a terminal event blocks. An active row with a terminal fold requires status repair before the copies can pass.
- Journal streams created before migration 23 may lack branches. [Links](../links/README.md), [delivery](../delivery/README.md) and [browser reconciliation](../reconcile/README.md) handle additional stores and cross-record checks.

# Hosted continuation proof

`verifyHostedContinuations({ campaign?, matches })` answers, for each `active` hosted match on the copies, whether it can be continued. It returns `{ clean, checks: { matchId, verified, reason? }[], proofHash }`. Completed and lobby matches get no check: completed games stay reviewable through `inspectSqliteHistories`, with or without provenance.

## Use

- It takes the same handles as `inspectSqliteHistories` and calls it first. `inspectAndVerifyHostedContinuations(handles)` returns `{ inspection, continuations }` from that one inspection, each equal to the separate call's report; no inspection is accepted from outside. The match handle is required. Without the campaign handle, every active match is refused with `campaign-store-missing`, because branch heads, rewinds and assigned copies live in the campaign store.
- It reads only the two handles. It never calls `getSQLiteService`, the custom-unit library, HTTP or a store constructor, and it writes nothing. The test asserts both copies are byte-identical afterwards, and that neither the global store nor `fetch` is called.
- `proofHash` is the sha256 of the canonical JSON of the format, the checks, `clean`, and the inspection's `reportHash` for the same snapshot, so it changes whenever a copied table changes.

## Checks in order

| First refusal                                            | What failed                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `campaign-store-missing`                                 | The campaign handle needed to check branches and assignments is absent.                                 |
| `history-blocked`                                        | History inspection rejected this match.                                                                 |
| `rewind-unresolved`                                      | The rewind proof is incomplete or a live command receipt extends past the cut.                          |
| `provenance-missing`                                     | The opening provides no reliable continuation rules.                                                    |
| `not-suspended`                                          | The engine reached an end event.                                                                        |
| `assigned-construction-refused`                          | A required construction is missing, altered or cannot be adapted.                                       |
| `recovery-refused`, `unit-unresolved`, `recovery-rolled` | Recovery cannot reconstruct every unit or the recorded opening, or it attempts to roll during the fold. |
| `journal-authority:<reason>`                             | The restart reader rejected the baseline, effective head, generation or latest command receipt.         |
| `journal-marker-mismatch`                                | A started marker does not identify a committed receipt for this stream within the live log.             |

## Boundaries

A verified rewind at a command boundary can resume. [Cold restart](../../../../lib/multiplayer/server/__tests__/ServerMatchHost.rewoundRestartResume.test.ts) and [copy verification](__tests__/rewoundContinuations.test.ts) cover two consecutive rewinds through generation 3. A cut inside a command or an opening without the required head receipt still fails. An unfinished trim needs the recovery writer. The read-only verifier cannot complete it.

Recovery uses the assigned copy for a bound canonical unit, the recorded snapshot for a custom unit and the installed catalog for an unassigned built-in. A missing custom snapshot blocks. The match store and [read-only adapter](hostedContinuationStore.ts) share the [command receipt readers](../../../../lib/multiplayer/server/DurableMatchStore.commandReceipts.ts). This check does not replay every superseded receipt, issue a new command or publish an outcome.
