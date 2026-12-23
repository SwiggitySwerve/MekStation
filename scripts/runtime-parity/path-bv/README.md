# Runtime-path BV (load = Java)

Measures what the app computes for every committed BattleMech: committed unit JSON, then the real
canonical open (`CanonicalUnitService`, `loadUnitIntoTab`, `UnitLoaderService`, mapper, unit store), then the
real status-bar hooks and UI. For each unit it records BV, validity, weight, MP and the BV terms
(`numericTerms(mechBVTerms(breakdown))`), and counts agreement with the committed Java reference.

```sh
node scripts/runtime-parity/path-bv/run.mjs --out <dir> [--sources <dir>] [--mekfiles <dir>] [--units a,b] [--runs 2] [--sequential | --concurrent] [--shards N]
```

Run from the repository root after `npm ci`. Everything is written under `<dir>`:

| File                      | Content                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rows.ndjson`             | one schema row per unit (`scripts/runtime-parity/shared/ROW-SCHEMA.md`); identical on every host                                                 |
| `summary.json`            | counts: units, errors by stage, BV exact/different/missing, validity agree/disagree/missing, `headline`                                          |
| `receipt.json`            | Node, platform, repo SHA, input hashes, scope, capture mode, per-run time and `process.resourceUsage()` (never a gate)                           |
| `java-differences.ndjson` | every unit that is not an exact BV or validity match (observed and Java value), and every unit whose `weightUsed` differs from `allocatedWeight` |
| `failure.json`            | only when the run did not complete: a named `reason`                                                                                             |
| `work/`                   | per-run capture logs and raw records                                                                                                             |

## Inputs

- **Join:** S0b's committed-catalog emitter output (`sources.ndjson` + `sources.ndjson.manifest.json`). `--sources <dir>`
  reads an existing output; otherwise the emitter runs as a child step (`scripts/ci/committed-catalog-sources.ts`) in its
  repo-only mode (`--reference-only`: Git, tsx and committed files only, no mm-data or JVM), which is what the hosted
  job uses. `--mekfiles <pinned mm-data>/data/mekfiles` switches it to the local source-text mode. The emitter must be on the
  ref being run (it is S0b's file). The source is one function, `obtainJoin` in `scripts/runtime-parity/shared/join.mjs`.
- **Java values:** `config/reference/reference-full.jsonl.gz`, verified by the scoreboard's own `prepareReference`.
- No network, no JVM, no `_scratch`.
- The `fetch` stub in `scripts/runtime-parity/shared/status-observer.js` (`json: async () => JSON.parse(...)`) is a **transport stub**: it serves
  the committed unit file's bytes to the real loader, which does the parsing and mapping. It is not a parse path of its own.

## Gated fields

`summary.gates` lists every count the nightly may gate on and which way is better, by path into `summary.json`. The nightly fails
a worse count and passes a better one by reading the direction from the file, not from a constant of its own.

| Key (path in `summary.json`) | Meaning                                                                       | Direction        |
| ---------------------------- | ----------------------------------------------------------------------------- | ---------------- |
| `bv.exact`                   | units whose runtime BV equals the Java BV (the headline `load=Java`)          | higher-is-better |
| `validity.agree`             | units whose runtime validity equals Java's                                    | higher-is-better |
| `weightOwners.agree`         | units whose status-bar weight equals the validator's allocated weight         | higher-is-better |
| `preview.equalsStatus`       | units whose record-sheet BV (the real `PreviewTab`'s) equals the status bar's | higher-is-better |

## Gate inputs: facts and the baseline

Beside the rows, the run writes `facts.ndjson`: per unit the gated facts (`bvExact`, `bvDistance`, `validity`, `weightOwners`, `previewEqualsStatus`, `previewStatusDistance`),
derived from the row and the Java reference by the battlemech deriver (`scripts/runtime-parity/shared/facts-battlemechs.mjs` on the shared core `facts-core.mjs`, imported by `run.mjs` directly). The record-sheet facts read `load.preview`, the BV
the real `PreviewTab` hands to the sheet renderer (`header.battleValue` of the `extractData` result), captured after the status read.
`node scripts/runtime-parity/shared/gate.mjs --measure load --run-dir <out>` compares them with the committed baseline
`config/parity-runtime/baseline-load.json`. `--write-baseline --reason "<why>" [--pr <n>]` writes that file from the run (SHA,
population hash, a `notes[]` entry) and refuses a narrowed run, differing runs or any failed or unknown unit. The rule, the file
schema and the report are in `scripts/runtime-parity/shared/BASELINE-SCHEMA.md`.

## Exit code

Non-zero only if the census did not complete: `S0A_REFERENCE_MISSING`, `S0B_MANIFEST_MISSING`, `INPUT_SHA_DRIFT`,
`MISSING_MANIFEST_ROWS`, `ZERO_UNITS_MEASURED`, `UNSUPPORTED_FAMILY`, `CAPTURE_INCOMPLETE`,
`CAPTURE_INFRASTRUCTURE_FAILURE`, `POPULATION_MISMATCH` (a capture must give exactly one record per planned unit), or
`NONDETERMINISTIC_ROWS` (two fresh capture processes must give byte-identical rows).
The `--runs` captures (default 2) are fresh Jest processes, each over the whole plan in its own `work/run-N/`, and they run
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
`work/run-N/shard-M/`, started together. Run 1 is split into consecutive parts and run 2 by stride (unit i to process i mod N), so
the two determinism captures never share a partition and a row that depends on which units shared its process fails
the gate. Completeness fails closed (`POPULATION_MISMATCH`): the parts must partition the plan and each process must
return exactly its own units. Records are joined in plan order and the byte-identity gate compares the runs exactly as
before, so rows, summary and facts are byte-identical to an unsharded run. Peak memory is about N times one
process's `maxRSS`, and with concurrent captures N times `--runs` processes run at once, so the default stays one process
per capture. `receipt.captureShards` and each run's `shards` (units, wall time and resources per process, in shard order)
and each run's `shardLayout` record a sharded run; the run's `resources` is then each field summed over its shards. An unsharded receipt is unchanged.

Parity differences never fail the run. `--units` narrows the run for local work (ids are sorted and de-duplicated) and is
recorded in `receipt.scope` with `populationCount`, so a narrowed run can never pass as the whole population.

## Compare tool

`node scripts/runtime-parity/path-bv/compare.mjs --rows <rows.ndjson> --out <dir> [--scratch <C3 scratch rows.jsonl>] [--java-terms]`

- `--scratch`: acceptance. Port rows against the scratch harness's rows on the same SHA, unit by unit (BV exactly, terms with C1's
  tolerance, validity, the issue sequence); lists every differing and unmatched unit in `compare-differences.ndjson` and exits 1 on any.
  Weight and MP are not in the scratch load rows and are reported as not comparable.
- `--java-terms`: term-wise against the committed Java reference with C1's mapping (`compare-family.cjs`): raw keys, no folding,
  absent terms counted by category; unequal terms in `java-term-differences.ndjson`. It never fails the run.
- The rules live in `scripts/runtime-parity/shared/compare.mjs` (shared with the reopen port).

## Files

`run.mjs` is the load measure's spec over the shared orchestrator `scripts/runtime-parity/shared/census.mjs` (inputs, population proof,
fresh captures, byte-identity gate, outputs, exit code; also used by the reopen runner); `join.mjs` (same lib) reads the join and
builds the plan; the status-bar read itself is the shared observer
`scripts/runtime-parity/shared/status-observer.js` (one owner, also used by the reopen capture); `capture.jest.js` is the Jest/jsdom capture
(selected only by `config/jest/runtime-path-bv.config.js`, and not named `*.test.*`, so default discovery never runs it);
`report.mjs` maps records to rows and counts. Tests: `node --test scripts/runtime-parity/path-bv/run.test.mjs`.
Families: battlemechs first; BA/infantry and the others follow.
