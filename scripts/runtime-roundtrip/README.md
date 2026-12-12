# Runtime round trip (reopen = load after save)

Measures what the app computes for every committed BattleMech before and after a real, cold save: the real canonical
open, the shared status-bar observation (**before**), serialize with the save dialog's writer (`serializeCustomLibraryState`,
which owns the era), a cold SQLite save through `UnitRepository`, the real
loader on what comes back from disk, a fresh unit store and the same observation (**after**). Rows carry both ends, the
lost source cells, the notice-residual equality, token changes and the changed, lost and added loaded mounts with the cells
they own, and the save lens laws L1-L3 (`documentLosses`, `saveDrift`, `viewDrift`; `scripts/lib/runtime-parity/lens-laws.cjs`)
(`scripts/lib/runtime-parity/ROW-SCHEMA.md`).

```sh
node scripts/runtime-roundtrip/run.mjs --out <dir> [--sources <dir>] [--mekfiles <dir>] [--units a,b] [--runs 2] [--sequential | --concurrent] [--shards N]
```

Run from the repository root after `npm ci`. The contract is the load port's (same inputs, same exit code, same files):
`rows.ndjson`, `summary.json`, `receipt.json`, `reopen-differences.ndjson`, `failure.json` on an incomplete census, and
`work/run-N/` with each capture's log, raw records and `sqlite-receipt.json`. The orchestration is the shared
`scripts/lib/runtime-parity/census.mjs`; `run.mjs` is only the reopen measure's spec.

The `--runs` captures (default 2) are fresh Jest processes, each over the whole plan in its own `work/run-N/` (its own `reopen.db` included), and they run
**concurrently when `CI` is set** (the hosted runner), so wall time is about one capture's. Locally the default stays
**sequential**, one after another as before, because each capture is a full Jest process and running them together needs
roughly `--runs` times one capture's `resources.maxRSS` (recorded per run in `receipt.json`; a local load capture peaks at about
2.9 GB). `--concurrent` opts in locally, `--sequential` opts out on CI, and the two together are an error. Rows, summary and facts are byte-identical either way, and `receipt.captureMode` records which
was used. Each run's `durationSeconds` is its own wall time, so concurrent runs overlap and do not add up to the invocation's.
Because concurrent captures share a wall clock, each run after the first starts `CONCURRENT_START_OFFSET_MS` (4 s) after the
one before it and runs under a different `TZ` (`Pacific/Kiritimati`, or `Pacific/Pago_Pago` when that is already the inherited
zone), so a row that carries a time- or zone-derived value still fails `NONDETERMINISTIC_ROWS`. `receipt.captureOffsetMs` and
`receipt.captureTimeZones` record both; a sequential run changes neither.

`--shards N` (default 1) splits every capture into N fresh Jest processes, in
`work/run-N/shard-M/` (each with its own `reopen.db`), started together. Run 1 is split into consecutive parts and run 2 by stride (unit i to process i mod N), so
the two determinism captures never share a partition and a row that depends on which units shared its process fails
the gate. Completeness fails closed (`POPULATION_MISMATCH`): the parts must partition the plan and each process must
return exactly its own units. Records are joined in plan order and the byte-identity gate compares the runs exactly as
before, so rows, summary and facts are byte-identical to an unsharded run. Peak memory is about N times one
process's `maxRSS`, and with concurrent captures N times `--runs` processes run at once, so the default stays one process
per capture. `receipt.captureShards` and each run's `shards` (units, wall time and resources per process, in shard order)
and each run's `shardLayout` record a sharded run; the run's `resources` is then each field summed over its shards. An unsharded receipt is unchanged.

## What is cold

As in C3's accepted census: every unit is written inside **one committed transaction** into a fresh database file
(`work/run-N/reopen.db`, one per capture process), the database is **closed** and a **fresh connection opened** once, and the
unit-store registry and tab manager are **cleared** before any read. Each readback is deep-compared with what was saved
(`sqlite-receipt.json` counts written, read and equal), the reopened store is asserted not to be the saved one, and the load
side of every row is observed by the same observer in the same process, never read from a stored file. `variant` is the unit
id, so catalog names cannot collide. Once per capture process, a positive control perturbs the reopened unit's editable
`year` (independent of frame/layout, so retained read-only installations stay valid) through the same `reopenLaws` helper
that measures L2 (`saveDrift`) and L3 (`viewDrift`), failing the capture at stage `law-control` if either law misses
`changed:year`.

## One observer

Both ends use `scripts/lib/runtime-parity/status-observer.js`, the function the load capture uses, so load BV (`before.bv`) and
reopen BV (`after.bv`) are one read by construction. Weight is the status bar's `weightUsed`; `allocatedWeight` is read from the
real validator input hook beside it, and the summary counts any unit where they differ at either end.

## Comparisons

`round-trip-diff.js` is C3's v2 logic: source cells against reopened cells, system cells by exact identity from
`MTFVocabulary.ts` (never a substring), owner bucket and kind from the notice classifiers, token changes, the unfiltered
`rawIdentityLosses`, the notice-residual equality, and the mount matching with owned cells. It does no observation.

## Counts

`summary.json` counts reopen = load, reopen = Java and load = Java (a null BV at either end and every error row are misses),
unit-level notice equality, weight owners, lost non-system cells by bucket, and mounts lost, changed and added.
`reopen-differences.ndjson` lists every unit whose reopen BV is not its load BV.

The third number, **saves with no loss confirmation**, is `summary.noLossConfirmation.before` (and the headline's
`no loss confirmation (before save) n/units`): rows whose loaded store would not make the save dialog ask, i.e. settled, loss tracking known,
no `unrecoveredCriticalSlots` entries and no `armorSaveLoss`. Each row's `saveLoss` carries those inputs as the dialog gets them
(read from the real `useUnitLoadDiagnostics()` by the shared observer, `getArmorSaveLoss` called not recomputed, entries with
`bucket`/`effectId`/`kind`/`responsibility`); `saveLossAfter` carries the same facts for the reopened store.
**The published nightly number is the BEFORE side.** `summary.noLossConfirmation.after` (and `summary.saveLossDetail.after`) is labelled
"loss already written to file; not a progress measure" and is never quotable as progress: after one cold save the warning has been shown
once and the loss is permanent in the file, so a high AFTER count means the opposite of improvement. It is not in the headline. The other
counts are under `summary.saveLossDetail.before` / `.after`; there is no `summary.saveLoss`.
The rule lives in `scripts/lib/runtime-parity/save-loss.mjs` (one file, so C3's stage-1 comparator can replace the source later).
Error and unsettled rows stay in the denominator and are never counted. Unknown
tracking is a harness failure for canonical loads (the capture asserts the loader supplied the list) and is never an empty list.

## Gated fields

`summary.gates` lists every count the nightly may gate on and which way is better, by path into `summary.json`. The nightly fails
a worse count and passes a better one by reading the direction from the file, not from a constant of its own.

| Key (path in `summary.json`) | Meaning                                                                           | Direction        |
| ---------------------------- | --------------------------------------------------------------------------------- | ---------------- |
| `reopenLoad.equal`           | units whose reopen BV equals their load BV (the headline `reopen=load`)           | higher-is-better |
| `reopenJava.equal`           | units whose reopen BV equals the Java BV                                          | higher-is-better |
| `noLossConfirmation.before`  | loaded units whose save dialog would not ask (the published number)               | higher-is-better |
| `noticeResidual.equal`       | units whose notice residual equals the non-system lost cells                      | higher-is-better |
| `noLossConfirmation.after`   | the same read on the reopened store: **not gated**, no direction (`gated: false`) | none             |

## Compare tool

`node scripts/runtime-roundtrip/compare.mjs --rows <rows.ndjson> --ref <A-units.json> --out <dir> [--receipt <receipt.json>] [--subset] [--require-same-sha]`
checks the port's per-unit load and reopen BVs against a reference census of the same SHA (C3's `A-units.json`), requires the
unit sets to be identical (`--subset` says a run was deliberately narrowed), and lists every difference. A port branch's HEAD is
never the reference's SHA, so the SHA is recorded unless `--require-same-sha` is given; prove the product tree is identical with
`git diff <runtimeSHA> HEAD -- src public`.

## Files

`run.mjs` (spec), `capture.jest.js` (the Jest/jsdom capture, selected only by `config/jest/runtime-roundtrip.config.js`, not
named `*.test.*`), `round-trip-diff.js`, `report.mjs` (rows and counts), `compare.mjs`. Tests: `node --test
scripts/runtime-roundtrip/run.test.mjs scripts/runtime-roundtrip/compare.test.mjs` (name the files; a directory is not accepted).

## Other families

Run the catalog comparison on the commit being tested. Point the separate
library check at that output directory and a fresh row file. For example,
from the repository root in PowerShell run

```powershell
$env:FAMILY_CATALOG_DIR = Join-Path $env:TEMP "catalog-$PID"
$env:FAMILY_LIBRARY_ROWS = Join-Path $env:TEMP "family-library-$PID.ndjson"
node --require tsx/cjs scripts/runtime-path-bv/catalog-comparison.mjs $env:FAMILY_CATALOG_DIR
node node_modules/jest/bin/jest.js --config config/jest/family-library.config.js --runInBand --coverage=false
```

The check verifies the catalog row hash, family counts and unique identities.
For vehicles, fighters, battle armor, infantry and ProtoMechs it compares
catalog BV with the original, editor serialization, stored document and
reopened serialization. It also compares the editor library fingerprint
excluding the copy's name and variant. Fetch is routed to the real API
handlers with an in-memory SQLite database. Store and repository instances
are cleared before reopening. Capital designs must refuse the save with no
write. That proves the refusal only. These rows do not measure component
mass, legality or the loss of source fields outside the fingerprint.
