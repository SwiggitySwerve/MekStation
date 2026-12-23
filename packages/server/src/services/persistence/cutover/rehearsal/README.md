# Rehearse a campaign cutover on copies

@spec openspec/specs/campaign-persistence/spec.md
@spec openspec/specs/campaign-authority/spec.md

Use [the offline command](../../../../../../../scripts/phase5/rehearse.ts) to check a fixed collection of copied stores. It writes a backup, a staged conversion, a separate restoration and a report under an explicit output directory. It cannot stop writers, discover omitted stores, switch the application to a new database, grant access or remove originals.

## Prepare the inputs

1. Stop all writers for the collection, including the server, Electron, browser tabs and maintenance tools. Preserve an independent copy of every source and its sidecars. Keep owner credentials separate. Use an isolated process with the Node SQLite binding for this checkout. A supplied browser snapshot also needs Playwright Chromium.
2. List the source instances, browser origins and profiles, databases, exports and recordings in scope. Reconcile that list against the supplied paths. Use absolute paths outside the app's data directory, its configured live databases and any link or junction. Keep output outside every source folder. Use an access-controlled location because backups and restored stores contain private records.
3. Supply the campaign SQLite copy and any matching multiplayer SQLite copy. Retain any `-wal`, `-shm` and `-journal` files with their original basenames beside the copied database. See the [SQLite contract](../sqlite/README.md).
4. For a browser profile, use [captureBrowserStores](../../../../../../../src/services/persistence/cutover/browser/captureBrowserStores.ts) and [serializeBrowserSnapshot](../../../../../../../src/services/persistence/cutover/browser/browserSnapshotBackup.ts) on the isolated source copy. Supply the snapshot file. The [browser verifier](../../../../../../../scripts/phase5/browser/index.ts) stages it under fresh database names in a disposable Chromium profile, closes the browser, reopens that profile and compares its contents.
5. Give a separate directory for [file records](../files/RULES.md). List every file exactly once by relative path and kind. The supported kinds are `replay-log`, `replay-index`, `simulation-snapshot` and `vault-bundle`. Unlisted, missing or unsupported files need resolution.

## Run

From the repository root, pipe one UTF-8 JSON object into `npm run --silent cutover:rehearse`. For example, a protected input file in PowerShell can be read with the following command.

```powershell
Get-Content -LiteralPath 'C:\rehearsal\request.json' -Raw -Encoding UTF8 | npm run --silent cutover:rehearse
$LASTEXITCODE
```

This example covers an isolated campaign and match database with no browser or file store. Give every field in `copies` explicitly. Use `null` only when the corresponding store is outside this run's scope.

```json
{
  "copies": {
    "copiesOnly": true,
    "writersStopped": true,
    "campaign": "C:/rehearsal/input/campaign.db",
    "matches": "C:/rehearsal/input/matches.db",
    "browser": null,
    "files": null,
    "output": "C:/rehearsal/proof"
  },
  "owners": []
}
```

For files, supply an object such as `{"root":"C:/rehearsal/exports","records":[{"path":"replay-index.json","kind":"replay-index"}]}`, including the referenced logs. Each bound solo campaign needs one entry in `owners` with its `campaignId` and existing `credential`. Feed these privately through standard input. Keep credentials out of arguments, console output, logs and source control. A missing or invalid credential stops conversion. The command cannot claim an older campaign.

## Read the result

Standard output gives the report location, hashes, flags and counts. Store the backup hash and proof hash independently of the working directory. Check the exit status and the full report together.

| Exit | Meaning                                                                   | Operator action                                                                                          |
| ---- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 0    | `activationReady` is true for the supplied set only.                      | Verify scope and the required operational checks before any separate activation decision.                |
| 1    | The request, copy, authority, conversion or verification step stopped.    | Treat the attempt as incomplete. Preserve it and recover from verified inputs.                           |
| 2    | `clean` is false.                                                         | Resolve every blocker and any outstanding review. Start again from consistent copies.                    |
| 3    | The stores reconcile, but one or more campaigns still need a GM decision. | Review the proposed values through the authorized campaign controls. An unresolved choice defers launch. |

- Compare `stages.restored` and `stages.converted`. They describe database schemas and content, counts of records, links, histories, access, delivery, files, the reopened browser profile and continuation checks. `absentLinks` identifies optional missing targets by source row hash, table, store, kind and target ID. Use the private [link inventory](../links/README.md) to investigate them.
- Inspect `conversion`, `campaigns`, `reviewRequired`, `blockers` and `repeated`. The [conversion](../campaign/convertCampaignRules.ts) verifies the source, preserves active selections and replicas, and records each new decision. Only the programmatic verifier can supply trusted [historical behavior](../../../../../../play/src/services/persistence/cutover/campaign/battleBehavior.ts) for the specific campaign, source instance and original payload hash. Exact equivalence permits one authorized v1 pin. A difference or uncertainty requires GM review. The CLI accepts no self-reported historical evidence. Browser-only campaigns remain `unconverted` and block until an authorized adoption is reconciled.
- The [history checks](../histories/README.md) and [browser checks](../reconcile/README.md) distinguish review of completed recordings from proof of continued play. Unexplained rewinds, missing required constructions, unresumable active battles, conflicts between copies, unchecked links and unresolved [access](../access/README.md) or [delivery](../delivery/README.md) issues block the rehearsal. Optional links can include retired matches and pruned library versions. Investigate any required external catalog or pinned design outside the copied data.

## Investigate a missing campaign

An exit of 2 means activation is blocked. Open the report at the path printed by the command. A `missing-campaign` entry in `blockers` names the missing campaign in `id` and the referencing table or journal in `reason`. For example, a journal can verify internally even when its campaign can no longer be opened.

```json
{
  "code": "missing-campaign",
  "id": "earlier-journal",
  "reason": "campaign-journal"
}
```

A source stream is reported as `campaign-journal` and a receiving device's item and rules streams as `campaign-replica`. The same ID can have both. A rules stream without its items also raises `sqlite-history` with reason `linkage-mismatch`. If the replica key cannot safely identify a campaign, the diagnostic names only the stream class.

The [campaign evidence check](campaignEvidence.ts) also names surviving assignments, grants, participant cursors, applied views, authority migrations, replacement receipts, operation reviews and staging rows. Check detached journal references, delivery epochs, generations and committed actions by their listed table. A rejected request or a private session ID alone cannot establish campaign ownership. A saved battle report can preserve a reference in its opening, but cannot authorize a launch or prove an outcome. An unreadable reference names only the affected table.

1. Look up each affected ID in the private inventory. The report lists each ID and source once across both copies. A dangling table reference also keeps the general `sqlite-link` finding with reason `dangling-reference`. When a hosted mission and registration disagree, check both campaign IDs in the private inventory. A malformed hosted campaign ID produces `unparseable-record` without exposing its contents.
2. Compare those records with an independent backup and the owner's account. A retained rule receipt or revoked solo credential can survive deletion. Neither proves intent. A remaining frozen design is another clue because the ordinary delete action removes those designs.
3. Preserve the receipts and history. If data was lost, recover a consistent set from a verified backup and rehearse fresh copies. If deletion and loss remain indistinguishable, leave activation blocked. The command cannot waive the finding.

For a solo battle with `sqlite-history` and reason `linkage-mismatch`, use the match ID in the history identifier to compare the saved opening, battle row and encounter. A suspended battle needs its encounter. A completed battle can outlive the encounter, but any surviving encounter must still name the original match. Restore consistent copies before retrying.

## Interruption, retry and restoration

The coordinator places verified backups under `backups/<sourceHash>/`. Each run creates a new `attempts/run-*/` containing `stage/` and `restore/`. Only the staged campaign database receives conversion writes. The separate restore comes from the backup. The coordinator checks the sources, backup and both copies, then repeats conversion on the stage using persisted decisions without new historical evidence. It compares the decisions and row changes and rechecks the copies before writing `report.json`.

After interruption, retain the incomplete attempt and run the command again against the same stopped copies. A reused backup must still verify. A changed or damaged backup needs investigation. Never use a partial stage as the source of truth. To exercise rollback, check the independently restored directory against the recorded backup hash, inventory and original counts. Open only disposable copies of those restored stores for any additional play checks. Keep the originals available.

A successful rehearsal establishes consistency within its supplied scope. It cannot prove that all player profiles were supplied, reconstruct absent external designs, verify every third-party or desktop backup, or guarantee later disk writes. A live switch needs separate authorization, a fresh write stop, a current verified backup and a new reconciliation covering the actual deployment.
