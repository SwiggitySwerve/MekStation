# quick-session Specification

## Purpose

Campaign-free quick games: setup wizard, temporary units, session event store, results and replay, quick-game log persistence, the CLI swarm runner with its BV prewarm and catalog hydration, swarm event-log persistence, the readable log formatter, the NDJSON replay loader, standalone replay recovery, and quick-game step and completion guards.

## Requirements

### Requirement: Quick Game Entry

Quick game SHALL be a mode separate from campaign gameplay.

#### Scenario: Access quick game

- **WHEN** the user opens Quick Game
- **THEN** a setup wizard SHALL guide configuration with no campaign context required

#### Scenario: Quick game setup steps

- **THEN** the wizard steps SHALL be: select units, configure difficulty, generate scenario, confirm
- **AND** any step SHALL be revisitable before confirmation

### Requirement: Temporary Unit Instances

Quick games SHALL use temporary, unpersisted unit instances.

#### Scenario: Create temporary instance

- **WHEN** a game starts with a selected vault unit
- **THEN** a temporary instance SHALL be created from the vault design, marked temporary and linked to no campaign

#### Scenario: Temporary instance scope

- **WHEN** the session ends
- **THEN** the instance SHALL be discarded, nothing SHALL be persisted to the database and the vault unit SHALL be unchanged

#### Scenario: Damage tracking in session

- **GIVEN** a temporary instance that took damage
- **THEN** unit status SHALL show current damage, and "Play Again" SHALL reset it

### Requirement: Session Event Store

A quick game SHALL keep its events in session memory for replay.

#### Scenario: Events stored in memory

- **WHEN** game events occur (movement, attacks, damage)
- **THEN** they SHALL be stored in session memory with the same structure as campaign events and NOT persisted to the database

#### Scenario: Session replay

- **GIVEN** a completed quick game
- **THEN** its events SHALL replay in the same UI as campaign games until the session ends

#### Scenario: Session storage survival

- **WHEN** an in-progress quick game's page is refreshed
- **THEN** state SHALL be restored from session storage and play SHALL continue where it left off

#### Scenario: Session end cleanup

- **WHEN** the browser tab is closed
- **THEN** all temporary instances and session events SHALL be discarded and no persistent state SHALL remain

### Requirement: Quick Game Results

A completed Quick Game SHALL show its outcome, turns, damage and unit losses. The player SHALL be able to return to setup with their units or choose a new force. Neither action SHALL start combat before the player reviews the next setup.

#### Scenario: Reach results from a finished skirmish

- **GIVEN** the active tactical session in this browser's Quick Game has the same nonempty ID as the displayed match
- **WHEN** the player reaches victory or the stored match report
- **THEN** the page SHALL offer Quick Game Results alongside Watch Replay
- **AND** the matching Quick Game SHALL show the MVP unit designation without an unknown pilot placeholder, and the match table SHALL omit the campaign XP column

#### Scenario: An encounter or an older match has no matching Quick Game

- **GIVEN** the Quick Game is absent or refers to another match
- **WHEN** the player opens a victory screen or match report
- **THEN** the page SHALL omit the Quick Game Results link and preserve the existing report and campaign actions

#### Scenario: Play again with the same units

- **WHEN** the player selects Play Again (Same Units)
- **THEN** setup SHALL retain the player force and scenario settings, with fresh unit instances and cleared battle damage
- **AND** the new game SHALL have no completed result, active tactical session or generated opponent

#### Scenario: Start a different force

- **WHEN** the player selects Play Again (New Force)
- **THEN** setup SHALL start with a new empty force and default settings

### Requirement: Shared Infrastructure

Quick games SHALL reuse campaign infrastructure where appropriate.

#### Scenario: Use scenario generation

- **THEN** the campaign scenario generator and all its templates and modifiers SHALL be available in quick setup

#### Scenario: Use game resolution logic

- **THEN** combat and damage SHALL use the same rules and resolution logic as campaigns, with consistent results

#### Scenario: Use replay viewer

- **THEN** replay SHALL use the campaign replay viewer with play, pause, step and scrub

### Requirement: CLI Swarm Runner

`scripts/run-simulation.ts` SHALL run swarms by wiring real-pilot-skill simulation, the Node catalog loader, pluggable AI players, random force/pilot generation, schema-versioned results and per-chassis aggregation into the sequential `BatchRunner` loop.

Primary input is `--config <path>` (JSON); flags override config values. Minimum flags:

- `--config <path>`: JSON config (primary input)
- `--runs <N>`: override `config.runs`
- `--seed <N>`: override `config.seed`
- `--bv-budget <N>`: BV budget for both sides
- `--era <name>`: era filter for both sides
- `--tech-base <IS|Clan|Mixed>`: tech-base filter
- `--ai-side-a <variant>` / `--ai-side-b <variant>`: AI variant per side
- `--pilots <vault|template>`: pilot generation strategy
- `--pilot-skill-band <green|regular|veteran|elite>`: template-synthesis skill band
- `--map-radius <N>`: hex map radius
- `--terrain-biome <name>`: `temperate` (default), `desert`, `mountain` or `urban`, recorded with the run but not yet used to generate its map; the legacy `none` SHALL warn and become `temperate`, and any other name SHALL be rejected
- `--output <path>`: output JSON path (default `./swarm-output.json`)

Flag values SHALL pass the same validation as the config file.

Sequential `BatchRunner.runBatch` SHALL be the only execution path; no worker-thread parallelism. A lint rule or test SHALL block `worker_threads` imports in `BatchRunner.ts` until Phase 7 opts in.

#### Scenario: Config file drives a swarm run

- **GIVEN** `scripts/swarm-configs/duel-3kbv-temperate.json` with `runs: 100`, `seed: 42`, each side `bvBudget: 3000`, `unitCount: 1`, `aiVariant: 'aggressive'` (A) / `'defensive'` (B), `pilotStrategy: 'template'`, era `3050`, IS tech base, `mapRadius: 12`
- **WHEN** `tsx scripts/run-simulation.ts --config scripts/swarm-configs/duel-3kbv-temperate.json` runs
- **THEN** it SHALL run 100 sequential simulations with seeds 42 through 141
- **AND** each SHALL pair random 3000 BV forces (side A era 3050 IS), each side driven by its AI variant
- **AND** output SHALL be written to `./swarm-output.json`

#### Scenario: Flag override beats config

- **GIVEN** that config (`runs: 100`) run with `--runs 5`
- **THEN** exactly 5 simulations SHALL run

#### Scenario: Determinism — same config + seed produces identical output

- **GIVEN** `--config <path> --seed 42 --runs 10` run twice
- **THEN** the two output files SHALL be byte-identical and every per-run `participants` payload SHALL match

#### Scenario: Throughput target met for 1,000 runs

- **GIVEN** `--config <small-config> --runs 1000` on an M1 / Ryzen-class developer machine
- **THEN** wall-clock time SHALL be under 60 seconds with no `Worker` threads or child processes spawned
- **AND** CI smoke runs MAY use a lower count and proportional budget; 1,000 runs / 60 seconds remains the explicit throughput proof

#### Scenario: PR validation keeps simulation proofs in fast smoke lanes

- **GIVEN** perf-sensitive simulation suites that run large statistical or combat-integration batches by default
- **WHEN** PR CI runs unit shards
- **THEN** those suites SHALL be excluded from ordinary unit shards and run in a dedicated perf-smoke job with explicit CI-scaled run counts and wall-clock budgets
- **AND** CI-scaled counts SHALL keep PR fan-out inside the short feedback window
- **AND** local/default settings SHALL keep the larger proof counts

#### Scenario: Output JSON validates against schema

- **THEN** every entry of a swarm run's `ISimulationRunResult[]` output SHALL have `schemaVersion: 2` and a `participants` array, and SHALL keep existing fields (`outcome`, `turnCount`, etc.)

#### Scenario: Worker-threads regression guard

- **GIVEN** a patch adding `import { Worker } from 'worker_threads'` to `src/simulation/runner/BatchRunner.ts`
- **THEN** the lint or test SHALL fail with a message naming Phase 7 as the unblock
- **AND** the patch SHALL NOT merge until Phase 7 explicitly opts in

### Requirement: Reproducible Swarm Configurations

`scripts/swarm-configs/` SHALL hold tracked JSON configs for standard runs (e.g. `duel-3kbv-temperate.json`, `lance-vs-lance-5kbv.json`). Each config SHALL fully specify its run with no flag overrides for any non-output knob.

#### Scenario: Example config covers full feature surface

- **THEN** `scripts/swarm-configs/duel-3kbv-temperate.json` SHALL contain `runs`, `seed`, `mapRadius`, `sideA`, `sideB`, each side with `bvBudget`, `unitCount`, `aiVariant`, `pilotStrategy`
- **AND** it SHALL run via `tsx scripts/run-simulation.ts --config scripts/swarm-configs/duel-3kbv-temperate.json` with no other flags

#### Scenario: Config schema validation rejects malformed input

- **GIVEN** a config missing `seed`
- **THEN** the CLI SHALL exit non-zero, name the missing field and run no simulation

### Requirement: BV Prewarm Required Before Force Generation

The swarm CLI (`scripts/run-simulation.ts`) SHALL prewarm catalog BV before calling `generateRandomForce`. `src/services/encounter/bvCatalogPrewarmer.ts` adds `bv` to each `IUnitIndexEntry`; the on-disk index stores no BV, so without prewarm every entry reads 0 BV and `generateRandomForce` throws `BudgetUnsatisfiableError`.

#### Scenario: Cold run on pristine cache prewarms catalog

- **GIVEN** `scripts/run-simulation.ts --config=<config> --runs=10` with no `.cache/swarm-bv-cache.json`
- **THEN** the prewarmer MUST run before any `generateRandomForce` call and log progress plus final populated/skipped counts
- **AND** `BudgetUnsatisfiableError` MUST NOT be thrown during force generation

#### Scenario: Warm run with valid cache skips full rebuild

- **GIVEN** a cache written for the current catalog version
- **THEN** the prewarmer MUST hit the cache, finish in milliseconds and apply the cached BV map without re-reading unit JSONs

### Requirement: Two-Tier BV Resolution

Tier 1 SHALL stamp `calculatedBV` per `unitId` from `validation-output/bv-validation-report.json`. Tier 2 SHALL use `calculateUnitBV()` (`src/utils/construction/bvAdapter.ts`) for entries the report lacks. Entries resolving to 0 in both tiers MUST return `bv: 0` and MUST be filtered as ineligible by `generateRandomForce`'s budget sanity check.

#### Scenario: Atlas resolves from Tier 1 report

- **GIVEN** the report covers `atlas-as7-d`
- **THEN** its `bv` MUST equal the report's `calculatedBV` and Tier 2 MUST NOT be invoked

#### Scenario: Tripod chassis falls back to Tier 2

- **GIVEN** a Tripod unit absent from the report
- **THEN** Tier 2 MUST be invoked; the BV MAY be 0 (the construction calculator does not support Tripods) and 0-BV entries MUST be filtered as ineligible

### Requirement: Disk Cache Keyed on Catalog Version + Total Units

After a cold rebuild the prewarmer SHALL write `.cache/swarm-bv-cache.json` with `catalogVersion`, `catalogTotalUnits`, `bvByUnitId` and `generatedAt`. A read MUST match both `catalogVersion` and `catalogTotalUnits` to the current catalog; either mismatch is a miss and triggers rebuild.

#### Scenario: Catalog version regen invalidates cache

- **GIVEN** a cache with `catalogVersion: '1.0.0'` and a catalog regenerated as `version: '1.1.0'`
- **THEN** the cache MUST be a miss and rebuild MUST proceed

#### Scenario: Stale catalog total invalidates cache

- **GIVEN** a cache with `catalogTotalUnits: 4225` and a catalog pruned to `totalUnits: 4100`
- **THEN** the cache MUST be a miss

### Requirement: Cache Path Is Gitignored and Test-Overridable

`.cache/swarm-bv-cache.json` MUST be gitignored. Tests MUST be able to override `cacheFilePath` (default `process.cwd()/.cache/swarm-bv-cache.json`) and `bvReportPath` (default `process.cwd()/validation-output/bv-validation-report.json`).

#### Scenario: Test passes fixture report path

- **WHEN** a test calls `prewarmCatalogBV(catalog, service, version, { bvReportPath: <fixture> })`
- **THEN** BV MUST load from the fixture, not the production validation-output path

### Requirement: CLI Swarm Runner Catalog Hydration

Per run, `scripts/run-simulation.ts` SHALL build a `UnitHydrationMap` and pass it as the 6th positional `SimulationRunner` constructor argument. Keys are runner-internal ids (`player-1`…`player-N` for side A, `opponent-1`…`opponent-N` for side B); values are `hydrateUnitFromFullUnit(fullUnit, runnerInternalId, weaponLookup)` from `src/simulation/runner/UnitHydration.ts`.

The single-medium-laser fallback in `createMinimalUnitState` MUST NOT be the default for swarm CLI runs. It MAY remain for direct `SimulationRunner` callers that omit hydration (preset mode `--preset=lance`, unit-test fixtures).

`WeaponLookup` SHALL be built once per CLI invocation via `buildWeaponLookupFromCatalogFiles(WEAPON_CATALOG_FILES)` and reused by every run, never rebuilt in the per-run loop.

#### Scenario: Atlas swarm run produces real-loadout attack events

- **GIVEN** side A hydrated with `atlas-as7-d` (4× medium laser, 1× AC/20, 1× LRM-20, 1× SRM-6; 7 mounts)
- **WHEN** the first Atlas `attack_declared` is emitted
- **THEN** `event.payload.weapons.length` SHALL be `7`, SHALL NOT be only the synthetic `player-1-weapon-1`, and every id SHALL exist in the catalog `WeaponLookup`

#### Scenario: Synthetic-laser fallback is reachable from non-swarm callers

- **GIVEN** a fixture constructing `new SimulationRunner(seed)` with no hydration
- **WHEN** `createInitialState(config)` builds state
- **THEN** the `createMinimalUnitState` fallback SHALL apply without a missing-hydration crash
- **AND** the fallback SHALL NOT reach any path starting at `scripts/run-simulation.ts`

#### Scenario: WeaponLookup is built once per CLI invocation

- **GIVEN** `--runs 100`
- **THEN** `buildWeaponLookupFromCatalogFiles(WEAPON_CATALOG_FILES)` SHALL run exactly once before the loop
- **AND** the same `WeaponLookup` reference SHALL serve every `hydrateUnitFromFullUnit` call in all 100 runs

### Requirement: Per-Game Event Log Persistence

Every CLI swarm encounter SHALL write its full event log, with no opt-out, to `simulation-reports/swarm/<gameId>.jsonl` as NDJSON: one JSON `IGameEvent` per line, `\n` separator, no trailing newline. Events SHALL be written in `result.events` order (increasing `sequence`) without re-sorting, filtering or transforming payloads. Swarm output JSON SHALL include `eventLogDir` = absolute path of `simulation-reports/swarm/`.

For each file the runner SHALL append an `ISwarmReplayManifestEntry` to `simulation-reports/replay-index.json`: `id`=`gameId`, `path`=`'swarm/<gameId>.jsonl'`, `replaySource`=`ReplaySource.Swarm`, `configName`=config file basename, `seed`=run seed, `batchTimestamp`=per-invocation timestamp (metadata only, not a directory), and `turns`/`winner`/`bvTotal` per the replay-library index conventions.

New runs SHALL NOT write the legacy `simulation-reports/games/<run-timestamp>/<gameId>.jsonl`; existing legacy files stay readable by the backfill scan (see `replay-library`).

#### Scenario: Five-run swarm produces five NDJSON files under the swarm partition

- **GIVEN** `tsx scripts/run-simulation.ts --config scripts/swarm-configs/duel-3kbv-temperate.json --runs 5 --seed 42`
- **THEN** `simulation-reports/swarm/` SHALL gain five `*.jsonl` files, each named by its `result.gameId`, each with line count = its `result.events.length`
- **AND** the output's `eventLogDir` SHALL point at `simulation-reports/swarm/`

#### Scenario: Persisted events round-trip via JSON.parse

- **THEN** every line of a persisted file SHALL be non-empty and `JSON.parse` into a valid `IGameEvent`
- **AND** `sequence` SHALL strictly increase line to line, and every `gameId` SHALL equal the file basename without `.jsonl`

#### Scenario: Each swarm run appends one manifest entry

- **GIVEN** that five-run swarm
- **THEN** `replay-index.json` SHALL gain five `ISwarmReplayManifestEntry` records, one per `gameId`, each with `replaySource=ReplaySource.Swarm`, `path='swarm/<gameId>.jsonl'`, `seed=42` and `configName='duel-3kbv-temperate'`

#### Scenario: New runs do not write to legacy flat layout

- **THEN** a new swarm SHALL write nothing under `simulation-reports/games/` and SHALL leave existing `simulation-reports/games/<ts>/<id>.jsonl` files untouched

### Requirement: Readable Event-Log Companion Formatter Contract

`scripts/format-event-log.py` SHALL convert a `<gameId>.jsonl` log (from Per-Game Event Log Persistence) into `<gameId>.readable.txt`. It SHALL read only canonical engine field names and SHALL NOT invent fields:

| Event type | Canonical payload fields the formatter MUST read |
|---|---|
| `movement_declared` | `unitId`, `from` (`IHexCoordinate`), `to` (`IHexCoordinate`), `facing`, `movementType`, `mpUsed`, `path?` |
| `attack_declared` | `attackerId`, `targetId`, `weapons`, `toHitNumber`, `modifiers` |
| `attack_resolved` | `attackerId`, `targetId`, `weaponId`, `roll`, `toHitNumber`, `hit`, `hitLocation?`, `damage?` |
| `damage_applied` | `unitId` OR `targetId`, `location`, `damage`, `armorRemaining`, `structureRemaining`, `locationDestroyed?`, `sourceUnitId?` |
| `psr_triggered` | `unitId`, `reason`, `additionalModifier`, `triggerSource` |
| `psr_resolved` | `unitId`, `targetNumber`, `roll`, `passed`, `reason`, `modifiers` |
| `heat_dissipated` | `unitId`, `amount`, `source`, `newTotal`, `previousTotal`, `breakdown.baseDissipation` |
| `heat_generated` | `unitId`, `amount`, `breakdown` (weapons / movement / terrain) |
| `ammo_consumed` | `unitId`, `binId`, `roundsConsumed` |
| `ammo_explosion` | `unitId`, `binId`, `location`, `damage`, `source` |
| `pilot_hit` | `unitId`, `totalWounds`, `source`, `consciousnessCheckRequired?` |
| `unit_destroyed` | `unitId`, `cause` |
| `turn_ended` | (no payload fields — turn number SHALL be read from the envelope `IGameEventBase.turn`) |

`IHexCoordinate` SHALL render in MegaMek 4-digit `NNNN` notation (digits 0-1 column, 2-3 row, both 1-indexed and zero-padded), converting axial `(q, r)` to offset `(col, row)` via the inverse of `convertOffsetToAxial`. Output SHALL be one line per event in increasing `sequence` order, with a turn-header line whenever `turn` changes.

#### Scenario: Movement event renders source and destination as 4-digit MegaMek hex labels

- **GIVEN** `movement_declared` payload `{unitId: "player-1", from: {q: -1, r: -11}, to: {q: 4, r: -12}, mpUsed: 5, facing: 2, movementType: "run"}`
- **THEN** the line SHALL contain 4-digit from and to labels (e.g. `0312` and `0813`) and `mp=5`

#### Scenario: Attack-resolved event reads `roll` and `toHitNumber` (not `rolled2d6` / `rolledTN`)

- **GIVEN** `attack_resolved` payload `{attackerId: "player-1", targetId: "opponent-2", weaponId: "srm-6-0", roll: 9, toHitNumber: 13, hit: false}`
- **THEN** the line SHALL contain `roll=9` and `TN=13`, not `roll=-` or `TN=-`

#### Scenario: Damage-applied event reads `armorRemaining` and `structureRemaining`

- **GIVEN** `damage_applied` payload `{unitId: "opponent-2", location: "center_torso", damage: 5, armorRemaining: 20, structureRemaining: 20}`
- **THEN** the line SHALL contain `armor=20` and `struct=20` (or equivalents) from those fields, not `armor_after=-` or `struct_after=-`

#### Scenario: PSR-resolved event reads `roll` (not `rolled2d6`)

- **GIVEN** `psr_resolved` payload `{unitId: "player-2", reason: "Kicked", targetNumber: 5, roll: 9, passed: true}`
- **THEN** the line SHALL contain `roll=9`, `TN=5` and `passed=True` (or `PASS`), not `roll=-`

#### Scenario: Heat-dissipated event reads `breakdown.baseDissipation` (not `heatSinkCount`)

- **GIVEN** `heat_dissipated` payload `{unitId: "player-1", amount: 10, source: "dissipation", newTotal: 0, previousTotal: 0, breakdown: {baseDissipation: 10, waterBonus: 0}}`
- **THEN** the line SHALL show a sink-count-equivalent of 10 from `breakdown.baseDissipation`, not `sinks=-`

#### Scenario: Ammo events read `binId` and `roundsConsumed` (not `ammoBinId` / `amount`)

- **GIVEN** `ammo_consumed` payload `{unitId: "player-1", binId: "lrm-ammo-0", roundsConsumed: 1}`
- **THEN** the line SHALL show the bin id from `binId` and the count from `roundsConsumed`

#### Scenario: Turn-ended event reads `turn` from the envelope

- **GIVEN** `turn_ended` with envelope `{turn: 5, ...}` and an empty payload
- **THEN** the line SHALL show `turn=5` from `IGameEventBase.turn`, not `turn=-`

### Requirement: Readable Event-Log Companion Columnar Layout

`scripts/format-event-log.py` SHALL emit each event as a fixed-width prefix plus variable summary, so `awk`, `grep` and `cut` work without per-type regexes:

```
s<seq:5d> t<turn:2d> <phase:8s> <side:9s> <actor:14s> <action:24s>  <action-summary>
```

| Column | Width | Source |
|---|---|---|
| `s<seq>` | 6 chars (`s` + 5-digit zero-padded sequence) | `event.sequence` |
| `t<turn>` | 3 chars (`t` + 2-digit zero-padded turn) | `event.turn` |
| `phase` | 8 chars (left-padded to 8) | `event.phase` value |
| `side` | 9 chars (left-padded to 9) | `event.side` if defined; else `'system   '` for events without `actorId`, or `MetricsCollector.sideFromUnitId(event.actorId)` for legacy streams |
| `actor` | 14 chars (right-truncated to 14) | `event.actorId` if defined; else `'-'` left-padded to 14 |
| `action` | 24 chars (left-padded to 24) | `event.type` lowercased |
| 2 spaces | 2 chars | literal |
| summary | variable | per-category template below |

The six columns plus five single-space separators form a 69-char prefix; using zero-based offsets, the spaces occupy 69–70 and the summary starts at 71. Summary templates:

| Category | Event types | Summary template |
|---|---|---|
| MOVE | `movement_declared`, `movement_locked` | `<from>→<to> mp=<n>(s<sh>+t<th>) disp=<d> [<step-kinds>]`; step-kinds is the comma-joined `IMovementStep.kind` chain (e.g. `forward,turn,forward`) when `payload.steps` exists, else `flags` from `payload.movementType` |
| WEAPON | `attack_declared`, `attack_resolved` | `→<target> <weapon> roll=<r>/<tn> <HIT\|MISS> loc=<l> dmg=<d>` |
| MELEE | `physical_attack_declared`, `physical_attack_resolved` | `→<target> <attackType> roll=<r>/<tn> <HIT\|MISS> dmg=<d> loc=<l>` |
| DAMAGE | `damage_applied`, `transfer_damage` | `<location> dmg=<d> armor=<armorRemaining> struct=<structureRemaining>` |
| CRIT | `critical_hit`, `critical_hit_resolved`, `component_destroyed` | `<location> slot=<n> <componentType>(<componentName>)` |
| HEAT | `heat_generated`, `heat_dissipated`, `heat_effect_applied` | `gen=<+n>/diss=<-n> total=<newTotal> effect=<threshold>` |
| PSR | `psr_triggered`, `psr_resolved`, `unit_fell`, `unit_stood`, `shutdown_check` | `<reason> tn=<n> roll=<r> <PASS\|FAIL>` |
| AMMO | `ammo_consumed`, `ammo_explosion` | `bin=<binId> rounds=<n>` or `bin=<binId> dmg=<d> loc=<l>` |
| LIFECYCLE | `unit_destroyed`, `location_destroyed`, `pilot_hit` | `<unitId> cause=<cause>` / `<location> via=<viaTransfer>` / `wounds=<n> source=<source>` |
| FLOW | `game_started`, `game_ended`, `turn_started`, `turn_ended`, `phase_changed`, `initiative_rolled` | per-event minimal (winner, phase, etc.) |

#### Scenario: Player-side movement event uses the canonical fixed-width prefix

- **GIVEN** `movement_declared` with `sequence: 42`, `turn: 5`, `phase: 'movement'`, `side: 'player'`, `actorId: 'player-1'`
- **THEN** the line SHALL begin `s00042 t05 movement player    player-1     ` (widths 6, 3, 8, 9, 14 with single-space separators)
- **AND** the action column SHALL start at zero-indexed position 45 and the summary at position 71

#### Scenario: System-authored event without actorId renders side as 'system' and actor as '-'

- **GIVEN** `turn_started` with no `actorId` (so no envelope `side`)
- **THEN** the side column SHALL be `system` padded to 9 and the actor column `-` padded to 14

#### Scenario: Legacy event stream without envelope side falls back to actorId-prefix lookup

- **GIVEN** a legacy `damage_applied` with `actorId: 'player-1'` and no `side`
- **THEN** the side column SHALL be `player`, from the `'player-'` prefix

#### Scenario: Movement event with steps array shows the chain decomposition

- **GIVEN** `movement_declared` with `mpUsed: 5`, `straightHexes: 4`, `turningMpCost: 1`, `netDisplacement: 4`, `steps: [forward, forward, turn, forward, forward]`
- **THEN** the summary SHALL contain `mp=5(s4+t1)`, `disp=4` and `[forward,forward,turn,forward,forward]` (or an equivalent comma-joined list)

### Requirement: Replay Viewer Consumes Persisted NDJSON Files

`JsonlFileLoader`, mounted on `src/pages/gameplay/games/[id]/replay.tsx`, SHALL accept a swarm `<gameId>.jsonl` by drag-and-drop or file picker and make its events the replay source, with no server upload, account or DB seeding. Parse pipeline:

1. Read the file as UTF-8.
2. Split on `\n`, dropping empty lines (trailing newline tolerated).
3. `JSON.parse` each line; on failure record `{ line: <1-indexed-line-number>, error: 'not valid JSON' }`.
4. Apply `isGameEvent` (from `src/types/gameplay/GameSessionInterfaces.ts`); on failure record `{ line: <1-indexed-line-number>, error: 'not a valid IGameEvent' }`.
5. With zero errors, promote the events and call `onEventsLoaded(events, filename)`.
6. With any error, show the per-line error list and promote nothing; the prior source stays.

While uploaded events are active, a status pill SHALL read "Loaded `<filename>` (`N` events, turns `<minTurn>`–`<maxTurn>`)" with a "Clear Upload" control that restores the underlying recording or load error. The file SHALL be processed only in-browser via `FileReader` and never sent over the network. Uploaded, demo and saved events SHALL drive the same `useSharedReplayPlayer` and `ReplayTimeline`.

#### Scenario: Drag-drop of a valid 50-event NDJSON file populates the replay player

- **GIVEN** a swarm `<gameId>.jsonl` of 50 valid events dropped on the open replay page
- **THEN** all 50 lines SHALL be validated and replace the displayed recording, the scrubber SHALL show 50 events, and the pill SHALL read `loaded <filename> (50 events, turns <min>–<max>)`

#### Scenario: A file with one malformed JSON line is rejected with a per-line error

- **GIVEN** line 47 is `{this is not json}`
- **THEN** the loader SHALL record `{ line: 47, error: 'not valid JSON' }`, promote nothing and visibly list the error

#### Scenario: A file where one line parses as JSON but is not an IGameEvent is rejected

- **GIVEN** line 12 is `{"foo":"bar"}`
- **THEN** the loader SHALL record `{ line: 12, error: 'not a valid IGameEvent' }`, promote nothing and keep the prior source

#### Scenario: Clearing an upload restores the original source

- **WHEN** "Clear Upload" is clicked
- **THEN** the page SHALL stop playback and return to the original match or demo at its first event, or show its load error if no recording was available

#### Scenario: Loaded events drive the shared scrubber

- **WHEN** "step forward" on `ReplayControls` is clicked with uploaded events active
- **THEN** `useSharedReplayPlayer.currentSequence` SHALL advance to the next uploaded `sequence` and the event-detail panel SHALL render that event

### Requirement: Quick-Game Results Page Renders Hex-Map Replay

`QuickGameResults` SHALL have a "Replay" tab showing a hex-map replay driven by `useHexMapStateFromEvents` over in-memory `game.events`, with playback from `useSharedReplayPlayer`.

#### Scenario: Replay tab is visible alongside existing tabs

- **GIVEN** a completed quick game with a populated `game.events`
- **THEN** the tabs SHALL be `Summary`, `Units`, `Damage`, `Timeline` and `Replay`
- **AND** `Replay` SHALL be keyboard-navigable via `useTabKeyboardNavigation`, and the other four panels SHALL render unchanged

#### Scenario: Replay panel projects hex-map state from in-memory events

- **WHEN** `QuickGameReplayPanel` mounts with `events={game.events}` and `gameId={game.id}`
- **THEN** it SHALL render `<HexMapDisplay>` with `tokens`, `hexTerrain`, `radius` and `events` from `useHexMapStateFromEvents(events, currentSequence)`
- **AND** it SHALL NOT render `JsonlFileLoader`, and SHALL reuse `<ReplayTimeline>` and `<ReplayControls>`

#### Scenario: Scrubber state is owned by useSharedReplayPlayer

- **WHEN** the user plays, pauses, steps, stops or drags the scrubber
- **THEN** all playback state SHALL flow through `useSharedReplayPlayer({ gameId, events })` with no separate replay state machine
- **AND** leaving the tab unmounts the panel; returning remounts it at sequence 0 (keeping scrubber position across tabs is out of scope)

### Requirement: Quick Game Event Log Persistence

A quick game whose store contains `GameEnded` SHALL write its full log to `simulation-reports/quick/<gameId>.jsonl`, triggered by the `QuickGameResults` mount/finalize lifecycle without blocking the results render. Format matches swarm output: one JSON `IGameEvent` per line, `\n` separator, no trailing newline, increasing `sequence`, payloads not re-sorted, filtered or transformed.

After writing, it SHALL append an `IQuickReplayManifestEntry` to `simulation-reports/replay-index.json`: `id`=`gameId`, `path`=`'quick/<gameId>.jsonl'`, `createdAt`=ISO 8601 write time, `turns`=count of `turn_started` (fallback `0`), `winner`=`GameEnded.payload.winner` (`null` for draws), `bvTotal`=sum of unit BVs in `GameCreated`, `playerSide`=the player's `GameSide`, `aiVariant`=the AI variant in use.

The persistence ID SHALL be the battle ID in the opening GameCreated event when that opening records house rules. A legacy record without that opening SHALL keep the Quick Game wrapper ID. The server's admission and duplicate checks SHALL remain authoritative.

#### Scenario: The setup and the completed battle have different IDs

- **GIVEN** a completed game with a rules-bearing opening whose battle ID differs from the setup ID
- **WHEN** Results submits the replay to the library, then reloads and submits it again
- **THEN** both requests SHALL use the opening battle ID and preserve the event sequence
- **AND** the second successful request SHALL leave one library entry for the battle

#### Scenario: Quick game persists on completion

- **WHEN** a quick game at `GameEnded` reaches `QuickGameResults`
- **THEN** `simulation-reports/quick/<gameId>.jsonl` SHALL exist with one JSON `IGameEvent` per line in `sequence` order and no trailing newline

#### Scenario: Quick game manifest entry is appended

- **WHEN** persistence finishes
- **THEN** `replay-index.json` SHALL gain one entry with `replaySource: ReplaySource.Quick`, `id`=`gameId` and `path`=`'quick/<gameId>.jsonl'`

#### Scenario: Persistence does not block results render

- **GIVEN** a slow disk
- **THEN** the damage matrix and summary tabs SHALL render without waiting for the write
- **AND** the write SHALL be observable through its promise/effect lifecycle and SHALL NOT throw a render-blocking error

#### Scenario: Quick game events carry replaySource=quick

- **THEN** every parsed line of a persisted quick log SHALL have `replaySource: ReplaySource.Quick`, or `undefined` for events from a quick game started under the legacy path

### Requirement: Standalone Replay Load Recovery

The standalone replay page SHALL show an accessible banner when its match log is missing or fails to load, distinguishing missing from failed and offering Retry. If the browser event timeline fails and no usable direct replay is active, the banner SHALL show that error. File upload SHALL stay available after any failure.

Retry SHALL re-read the current game's match log and refresh the browser timeline, show pending feedback and block duplicate retries. Success SHALL remove the banner and show the replay; failure SHALL stay retryable.

Source precedence: uploaded events > persisted match-log events > browser events. Clearing an upload SHALL restore the prior source without reloading the match log. An active upload SHALL hide match-log failure feedback. A usable direct replay SHALL stay visible while its fallback browser timeline is loading or failed. Responses from a superseded game or disposed load SHALL NOT replace current load state, even if their JSON finishes parsing after navigation.

#### Scenario: Match log is missing

- **GIVEN** the match-log read returns HTTP 404 and no upload is active
- **THEN** once loading settles the page SHALL show a missing-replay banner with enabled Retry, and upload SHALL stay available

#### Scenario: Match log fails to load

- **GIVEN** the read returns a non-404 failure status, rejects, or returns unparseable JSON, with no active upload
- **THEN** once loading settles the page SHALL show a load-failure banner with enabled Retry

#### Scenario: Retry recovers playback

- **GIVEN** a missing or failed banner
- **WHEN** Retry is activated repeatedly before the request settles
- **THEN** exactly one additional match-log request SHALL be issued and the timeline refreshed, with Retry pending and disabled
- **WHEN** the request succeeds
- **THEN** the banner SHALL be removed and the recovered replay shown

#### Scenario: A retry fails again

- **WHEN** a pending retry fails
- **THEN** the failure SHALL be shown and Retry re-enabled

#### Scenario: Browser timeline fails

- **GIVEN** the browser timeline errors and no direct replay is active
- **THEN** the banner SHALL show that error with Retry, and upload SHALL stay available

#### Scenario: Direct playback survives a fallback timeline failure

- **GIVEN** persisted match-log or uploaded events are active
- **THEN** direct playback SHALL stay visible while the fallback browser timeline is loading or failed

#### Scenario: Upload precedence survives a match-log failure

- **GIVEN** a missing or failed match-log banner
- **WHEN** a valid file is loaded
- **THEN** uploaded events SHALL become active and the banner SHALL hide
- **WHEN** the upload is cleared
- **THEN** the prior source and any unresolved banner SHALL return without another match-log request

#### Scenario: Clearing an upload restores persisted events

- **GIVEN** persisted match-log events loaded before an upload
- **WHEN** the upload is cleared
- **THEN** those persisted events SHALL be active again without another read

#### Scenario: Previous response finishes parsing after navigation

- **GIVEN** the previous game's match-log response is still parsing
- **WHEN** the page moves to a game whose replay is missing and the old response then finishes
- **THEN** the missing-replay banner SHALL remain and the old events SHALL NOT appear

### Requirement: Quick Game Setup Transition Boundaries

`nextStep` SHALL advance only from a valid nonterminal setup step. With no game, or from Review, Playing, Results or an unknown step, it SHALL leave the store unchanged. At least one player unit SHALL still be required.

#### Scenario: Setup advances through its valid steps

- **GIVEN** unit selection with at least one player unit
- **THEN** `nextStep` SHALL advance to scenario configuration, and again to Review

#### Scenario: Invalid and terminal steps cannot wrap into setup

- **GIVEN** no game, or a game at Review, Playing, Results or an unknown step
- **THEN** `nextStep` SHALL leave the store unchanged

#### Scenario: Empty player force cannot advance

- **GIVEN** unit selection with no player unit
- **THEN** `nextStep` SHALL stay at unit selection and show the existing validation error

### Requirement: Quick Game Battle Error Recovery

The Battle Error card SHALL show the failure and offer Start New Setup, which SHALL call `playAgain(false)` to create a fresh setup with the same player units and scenario configuration, cleared damage and no battle result. It SHALL NOT start combat automatically.

#### Scenario: Recover from a failed battle

- **WHEN** Start New Setup is activated on Battle Error
- **THEN** `playAgain(false)` SHALL create a fresh setup and clear the error, and combat SHALL NOT start automatically

### Requirement: Quick Game Completion Guard

`endGame` SHALL accept completion only when the game is Active at step Playing.

#### Scenario: Active playing game completes

- **WHEN** `endGame` is called for an Active game at Playing
- **THEN** the game SHALL become Completed at Results with the supplied result and a completion timestamp

#### Scenario: Invalid completion attempt

- **WHEN** `endGame` is called with no game or outside Active and Playing
- **THEN** the store SHALL remain unchanged

#### Scenario: Duplicate completion submission

- **WHEN** `endGame` is called again on a completed game with a different result
- **THEN** the first result and completion timestamp SHALL remain unchanged
