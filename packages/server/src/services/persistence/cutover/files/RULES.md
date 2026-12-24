# File cutover rules

This adapter carries replay logs, replay indexes, simulation snapshots and vault exports. These records live as files outside SQLite and IndexedDB. It serves Phase 5 of [the cutover rules](../RULES.md): back up, convert into staging and reconcile every record without deleting originals. It also applies the "Multiplayer and exports" and "Battles and replay" rows of [the records table](../RULES.md), which say to preserve simulation recordings separately from live match history and to test older vault exports separately.

What the carried files look like:

- A replay log is `simulation-reports/<source>/<gameId>.jsonl`, one folder per `ReplaySource`. One `replay-index.json` sits beside those folders. Older swarm logs are in `simulation-reports/games/<timestamp>/`. Nothing writes there now, and the backfill scan still reads them.
- The index can be rebuilt. If it is missing, the reader scans the logs. The writer replaces it with a temporary file and a rename.
- Each line of a log is the event exactly as the game made it, without a wrapper. Within one game the sequence numbers only rise, so readers do not sort.
- A `.mekbundle` is a signed vault export of units, pilots or forces.

## Scope

- The caller passes every root and every relative path explicitly. The adapter never lists a directory, never infers paths and never reads outside the given roots.
- It is copy-only. It never deletes, renames, truncates or overwrites a source file or an existing destination. The only files it renames or removes are its own temporary files.
- It does no activation and no conversion. Bytes are carried exactly. Paths and replay-index references stay the same.

## Paths (`fileCutoverPaths.ts`)

A carried path must be non-empty, relative, POSIX-separated and NFC-normalized. It may not contain:

- `..` (reported as `path-escape`)
- an absolute or drive-letter start (`path-escape`)
- an empty or `.` segment
- a backslash, `:`, `<>"|?*` or a control character
- a segment ending in a dot or a space, which Windows silently strips
- a Windows device name

Two paths that are equal after NFC normalization and lowercasing are aliases. They are rejected before any I/O, because they are distinct on a case-sensitive source but one file on a case-insensitive target. Backup and restore roots must not contain each other (`root-overlap`).

## Filesystem (`fileCutoverIo.ts`)

- Each access walks the path from the root with `lstat`. A link or junction at any segment fails as `link`, and so does the root itself. A hard-linked file (`nlink > 1`) also fails as `link`.
- The file is opened and its `dev:ino` is compared with the walked `lstat`. A mismatch means the file was replaced in between and fails as `source-changed`. So does a size change during the read.
- Two requests that resolve to one `dev:ino` fail as `alias`.
- Hashes are SHA-256 over the exact bytes that were read. Shape checks and writes use those same bytes.
- A write goes to `<uuid>.partial` beside the destination, is flushed, and is then renamed to the final name, so the final name never holds part of a file. A destination that exists just before the rename fails as `destination-conflict`. A failed write removes its temporary file.

## Shapes (`fileCutoverShapes.ts`)

The caller declares each file's kind. The file name must match the kind, and the bytes must be BOM-free UTF-8. Shape checks call existing code wherever it exists.

| Kind                  | File name           | Shape check                                                                                                                                                                                                                                    |
| --------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replay-log`          | `*.jsonl`           | Each line goes through `deserializeEvent` and must pass `isGameEvent`. An empty file means 0 events. One trailing `\n` is allowed. A blank line inside the file is rejected.                                                                   |
| `replay-index`        | `replay-index.json` | JSON array. Each entry needs a string `id`, a `replaySource` from the `ReplaySource` enum and a safe relative `path` with basename `<id>.jsonl`. Unknown sources fail. The library reader skips them, but a carried record may not be dropped. |
| `simulation-snapshot` | `*.json`            | `ISnapshot` from `SnapshotManager`: a finite `seed`, an object `config`, a string `timestamp`, an array `violations` and `events` that all pass `isGameEvent`.                                                                                 |
| `vault-bundle`        | `*.mekbundle`       | `parseBundle`. `isBundleVersionCompatible` is recorded as `versionCompatible`. Older majors are kept and flagged, not rejected.                                                                                                                |

## Inventory (`fileCutoverInventory.ts`)

`inventoryFiles(root, requests)` returns records sorted by path. Each record has the path, kind, size, SHA-256 and a shape summary. A replay-index entry path resolves against the index's directory. It must name an inventoried `replay-log`, and each log may be linked at most once. Anything else fails as `manifest-link`. Replay logs that no index links to are listed in `unindexedReplayLogs`, for example legacy `games/<timestamp>/` logs, which the backfill scan recovers. Any failure fails the whole inventory, and every failure found is returned.

## Reconciliation

`reconcileInventories(expected, actual)` compares path, kind, size and SHA-256. It returns `matched`, `missing`, `unexpected`, `changed` and `clean`. It is pure.

## Backup (`fileCutoverBackup.ts`)

`backupFiles({ sourceRoot, backupRoot, files })` runs these steps:

1. Inventories the source.
2. Plans every destination under `backupRoot/files/`. An absent file is copied. A file with identical bytes is skipped. Different bytes fail the run as `destination-conflict`. All of this happens before anything is written.
3. Writes the planned files.
4. Re-inventories the source. Any drift fails as `source-changed`.
5. Re-inventories the copy. Any drift fails as `backup-mismatch`.
6. Writes `file-cutover-receipt.json` last.

The receipt is deterministic JSON with no timestamps. A backup without a receipt is unverified. A repeat run with unchanged inputs copies nothing and succeeds. A different existing receipt is a conflict.

## Restore

`restoreFiles({ backupRoot, targetRoot })` runs these steps:

1. Verifies the receipt shape and every backed-up file against it (`invalid-receipt`, `backup-mismatch`).
2. Plans the target the same way as a backup: absent files are created, identical files are skipped, and a conflict fails before any write.
3. Re-inventories the target with shape and index-link checks. The result must equal the receipt (`restore-mismatch`).

Running it again is a no-op. Restore uses the original relative paths.

## History analysis (`fileHistoryAnalysis.ts`, `fileHistoryEvents.ts`)

`analyzeFileHistory(root, inventory)` is read-only. It re-inventories exactly the inventory's files. If the copy can't be read, the input is `unreadable`. If it differs from the inventory, the input is `changed`. Either way the report has no records and is not clean. Otherwise each record gets one status, taken from its highest-ranked issue:

| Status               | Raised when                                                                                                                                                             | Owner                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `unresolved-version` | A `GameCreated` producer version is invalid or above the reader maximum, or a bundle major is incompatible                                                              | `readLogReplayFidelityVersion`, `isBundleVersionCompatible` |
| `incomplete-opening` | Admission refuses the opening of a producer that claims recorded rules (rules or seed missing), or the opening owner refuses the history                                | `loadReplayLibraryNdjson`, `assertReadableBattleHistory`    |
| `blocked`            | Admission refuses any other event (codes are the pipeline's reasons, with line and evidence digest)                                                                     | `loadReplayLibraryNdjson`                                   |
| `wrong-match`        | An event's `gameId` differs from the log's file id (snapshots: from their opening's id)                                                                                 | `invalidBattleEventIndex`                                   |
| `cross-link`         | Index `replaySource` differs from the log's partition, index `seed` differs from the recorded seed, or the snapshot file-name seed or recorded seed differs from `seed` | this module                                                 |
| `gap`                | Sequences are not `0..n-1`, or the first event is not `GameCreated`                                                                                                     | `invalidBattleEventIndex`                                   |
| `ambiguous`          | A second opening, more than one `GameEnded`, events after the end, or one match id in more than one replay log                                                          | `invalidBattleEventIndex`, this module                      |
| `invalid-export`     | The vault owner refuses export metadata for a reason other than version                                                                                                 | `validateBundleMetadata`                                    |

Records without issues are `verified`. Zero-event logs and snapshots are `empty`. A report is clean only when the input matched and every record is `verified` or `empty`. Accepted histories report the stream id (`<replaySource>/<id>` when indexed, else the path without extension), match id, sequence range, event count, the shared surface report's state digest and schema fingerprint, the producer version and recorded seed. They also report the outcome: `finished` (winner, reason, turns) or `suspended` (last sequence, turns). Turns come from `replayTurnCount`. Vault records report version, app version, content type, item count and compatibility. Reports carry no event payloads, bundle payloads, signatures, keys or owner messages. Their limits are listed in `FILE_HISTORY_LIMITS`.

## Limits

- Root ancestry is not checked: only the root itself and the segments below it are. The caller supplies trusted root directories.
- There is still a race window between the `dev:ino` comparison and the read. It is narrow, and both the re-inventory and the size check catch content changes. The adapter cannot lock files against other processes, so writers must be stopped first, as roadmap 5.2 requires.
- A failed backup can leave some of the files under `files/`, but no receipt. A rerun resumes it and skips identical files. A killed process can also leave one `.partial` file, which no later run reads or removes.
- The check for an existing destination and the rename are two steps. A file that another process creates between them is replaced, so writers must be stopped first.
- File metadata (mtime, mode, ACLs) is not carried. Only bytes and relative paths are.
- Backup and restore do not replay or digest replay logs. History analysis digests admitted histories review-exact through the replay owners. It hydrates no session and proves no seeded continuation.
- Server match logs, SQLite rows and browser stores belong to the sibling `sqlite/` and `browser/` adapters.
