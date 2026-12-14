# Offline SQLite copy and restore

This folder copies, stages and restores MekStation SQLite files for the Phase 5 rehearsal and cutover ([roadmap](../../../../../openspec/planning/ACTIVE-CHANGES-ROADMAP.md#5--convert-and-switch-once), [records to reconcile](../../../../../docs/audits/2026-12-12-mekstation-direction.md#records-to-reconcile-before-cutover)). It moves bytes and proves them. Domain conversion belongs to the staging coordinator.

## API

| Function                                                                     | Result                                                                                                                                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createSqliteCopyRun({ sources, destinationDir, quiescence, hooks? })`       | Creates `destinationDir/run-<content id>/` and returns `{ runDir, runHash, reused, manifest, incompleteRuns }`.                                                     |
| `verifySqliteCopyRun({ runDir, expectedRunHash? })`                          | Returns `{ ok, problems, runHash?, manifest? }` and reports every problem without throwing.                                                                         |
| `createSqliteStagingCopy({ runDir, stagingDir, expectedRunHash?, labels? })` | Creates `stagingDir/<label>.db` and `staging.json`, then returns `{ stagingDir, fromRunHash, databases }`. The coordinator may transform these copies.              |
| `restoreSqliteCopyRun({ runDir, targetDir, expectedRunHash?, labels? })`     | Creates `targetDir/<label>.db` and `restore.json`, re-proves every table and returns `{ targetDir, fromRunHash, databases[{ label, path, sha256, differences }] }`. |
| `inventorySqliteDatabase(db)` and `compareSqliteInventories(a, b)`           | Return the per-database inventory and differences used throughout, so the coordinator can compare its own handles.                                                  |

Failures throw `SqliteCopyError` with a `SqliteCopyErrorCode`.

## Requirements for callers

- **Paths.** Each source and target path must be supplied and absolute. The module never uses a default. It refuses `:memory:`, `file:` URIs, anything under `<cwd>/data`, the configured `DATABASE_PATH` or `MULTIPLAYER_DB_PATH`, and targets in or under a source's folder. Give the campaign database (`SQLiteService`) and the match database (`DurableMatchStore`) separate labels. A run may contain either or both.
- **Stop writers first.** Stop the server, Electron app and every tool that holds the files, then pass `quiescence: { writersStopped: true }`. The run cannot stop writers. It fingerprints each source's main file, `-wal` and `-journal` before and after copying them and refuses with `SourceChangedDuringCopy` if any changed. A write that starts and finishes between the two reads of one file can only be detected through these fingerprints. `-shm` is retained but excluded because readers update it.
- **Sources are read as files only.** SQLite never opens a source, so the run takes no locks and creates no `-shm` or `-wal` beside it. The snapshot is built from the retained copies: SQLite replays committed WAL frames, rolls back a hot journal and checkpoints into rollback-journal mode. Uncommitted WAL frames are dropped exactly as SQLite would drop them.
- **Keep the run hash.** `runHash` seals the manifest. Store it outside the run and pass it as `expectedRunHash`. Without it, verification catches damage and edits, but someone who rewrites both the files and the manifest can evade it.

## Run layout

```
run-<id>/manifest.json               format, run id, quiescence, per-database entries, manifestHash
run-<id>/originals/<label>/<name>*   byte copies of main, -wal, -shm, -journal as found
run-<id>/snapshot/<label>.db         consistent single-file database
run-<id>/inventory/<label>.keys.json sorted key tuples per table
```

The run id is derived from each label and its logical content hash. An unchanged repeat therefore returns the existing verified run with `reused: true`. An existing run that fails verification is never replaced (`ExistingRunInvalid`). Work happens in `destinationDir/.partial-*` and is renamed into place only after the manifest is written. Interrupted runs leave only these partial directories. Later runs ignore them, report them in `incompleteRuns`, and never delete them. Staging and restoration work in a hidden sibling of the target and rename it onto an absent or empty target. Any existing content is refused with `TargetNotEmpty`.

## What the inventory proves

For each database, the inventory proves `integrity_check`, `user_version` and a schema hash covering every `sqlite_schema` row. For every table, including unknown and keyless tables, it records the columns, key columns, row count, content hash and key hash. Primary keys are used where declared. Otherwise `rowid` is used. Cells keep their storage class: integers are read as exact 64-bit values, and blobs are hashed byte for byte. Row hashes are sorted, so the physical order does not matter. For each declared foreign key, it records the edge count, edge hash and the dangling rows reported by `foreign_key_check`. Pre-existing violations are recorded and preserved, not repaired. The coordinator blocks activation on them.

## Limits

- References that are not declared as SQLite foreign keys, such as match IDs in JSON or campaign IDs across the two files, are not edges here. The staging coordinator reconciles them.
- Virtual tables are listed without content hashes. Their shadow tables are hashed.
- Browser stores such as IndexedDB and `localStorage`, and the Electron backup archive, are outside this folder.
- Restored files are named `<label>.db` in rollback-journal mode. Putting them back where the app reads them is an activation step, not a restore step.
