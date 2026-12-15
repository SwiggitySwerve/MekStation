# replay-library Specification

## Purpose

Replay sources, self-contained manifest entries, the partitioned on-disk layout, the central replay index (reader, atomic writer, backfill scan), the Replay Library page, tactical replay controls and map fidelity, and the shared authority pipeline that replay, recovery and catch-up use.

## Requirements

### Requirement: ReplaySource Enum

`ReplaySource` SHALL have exactly `Swarm`, `Quick`, `PvP`, `Campaign` and `Encounter`, serialized as `'swarm'`, `'quick'`, `'pvp'`, `'campaign'` and `'encounter'`. It SHALL be the single discriminator at every layer: envelope field, manifest discriminant, partition directory name and library filter values.

#### Scenario: Enum has exactly five values

- **THEN** `Object.values(ReplaySource)` SHALL equal `['swarm', 'quick', 'pvp', 'campaign', 'encounter']` in any order

#### Scenario: Enum value matches partition directory name

- **THEN** the partition directory for any value `s` SHALL be its string value (e.g. `ReplaySource.Encounter` → `simulation-reports/encounter/`)

#### Scenario: Exhaustive switch fails compilation if a variant is missed

- **GIVEN** a `switch (entry.replaySource)` omitting one of the five cases
- **THEN** strict TypeScript compilation SHALL fail with `Type 'ReplaySource' is not assignable to type 'never'` or an equivalent exhaustiveness error

### Requirement: IReplayManifestEntry Discriminated Union

`IReplayManifestEntry` SHALL be a union of exactly five members, one per `ReplaySource`. Every member SHALL extend a base with `id: string` (the `gameId`), `replaySource: ReplaySource`, `path: string` (relative to `simulation-reports/`), `createdAt: string` (ISO 8601), `turns: number`, `winner: GameSide | null` and `bvTotal: number`. Source-specific fields:

- `ISwarmReplayManifestEntry` (`Swarm`): `configName: string`, `seed: number`, `batchTimestamp: string`
- `IQuickReplayManifestEntry` (`Quick`): `playerSide: GameSide`, `aiVariant: string`
- `IPvPReplayManifestEntry` (`PvP`): `opponentName: string`, `matchId: string`
- `ICampaignReplayManifestEntry` (`Campaign`): `campaignId: string`, `missionId: string`, `difficulty: string`
- `IEncounterReplayManifestEntry` (`Encounter`): `encounterId: string`, `encounterName: string`, `templateType: ScenarioTemplateType | null`, `playerForceSummary: string`, `opponentSummary: string`

`bvTotal` SHALL be computed from unit data at write time and never recomputed on read. Encounter summaries SHALL be plain strings so a row renders without resolving external state; the entry SHALL stay self-contained even after its encounter row in `EncounterRepository` is deleted.

#### Scenario: Swarm manifest entry has source-specific fields

- **GIVEN** a `SimulationRunner` run with `configName='duel-3kbv-temperate'`, `seed=42`, completed `gameId='sim-7'`
- **THEN** the entry SHALL be an `ISwarmReplayManifestEntry` with `replaySource=ReplaySource.Swarm`, `configName='duel-3kbv-temperate'`, `seed=42`, `id='sim-7'`

#### Scenario: Quick manifest entry has source-specific fields

- **GIVEN** a quick game completed with `playerSide=GameSide.Player`, `aiVariant='aggressive-v2'`
- **THEN** the entry SHALL be an `IQuickReplayManifestEntry` with `replaySource=ReplaySource.Quick` and `aiVariant='aggressive-v2'`

#### Scenario: Encounter manifest entry has source-specific fields

- **GIVEN** an encounter battle with `encounterId='encounter-abc'`, `encounterName='Foothold Strike'`, `templateType=ScenarioTemplateType.Skirmish`, completed `gameId='session-77'`
- **THEN** the entry SHALL be an `IEncounterReplayManifestEntry` with `replaySource=ReplaySource.Encounter` and exactly those `encounterId`, `encounterName`, `templateType` and `id='session-77'`

#### Scenario: Custom encounter entry has null templateType

- **GIVEN** an encounter created without a scenario template
- **THEN** `entry.templateType` SHALL be `null`

#### Scenario: bvTotal is stored at write time not derived on read

- **GIVEN** an entry written with `bvTotal=4500`
- **THEN** reading it SHALL return `bvTotal=4500` without running any BV recomputation

#### Scenario: Discriminated union narrows on replaySource

- **THEN** inside an `entry.replaySource === ReplaySource.Encounter` branch, `entry.encounterId` SHALL compile without a type assertion

#### Scenario: Encounter summary strings survive source-force deletion

- **GIVEN** an encounter entry with `playerForceSummary='Lance Alpha (4500 BV, 4 units)'` whose source force `'Alpha'` was later deleted from `ForceRepository`
- **WHEN** the Library row renders it
- **THEN** the row SHALL show the literal `'Lance Alpha (4500 BV, 4 units)'` without calling `getForceById` or any resolver

### Requirement: Filesystem Partition Layout

Replay logs SHALL be stored at `simulation-reports/<source>/<gameId>.jsonl`, where `<source>` is a `ReplaySource` string value. Writers SHALL NOT write swarm logs to the legacy `simulation-reports/games/<run-timestamp>/<gameId>.jsonl`. A single `replay-index.json` SHALL sit at the top of `simulation-reports/` beside the five partitions.

#### Scenario: Swarm runner writes under simulation-reports/swarm/

- **GIVEN** a swarm run producing `gameId='sim-1'`
- **THEN** the log SHALL be at `simulation-reports/swarm/sim-1.jsonl` and nothing SHALL be written under `simulation-reports/games/`

#### Scenario: Quick game persists under simulation-reports/quick/

- **GIVEN** a quick game completed with `gameId='quick-99'`
- **WHEN** the QuickGameResults page's persist effect completes
- **THEN** the log SHALL be at `simulation-reports/quick/quick-99.jsonl`

#### Scenario: Encounter battle persists under simulation-reports/encounter/

- **GIVEN** an encounter battle reaching terminal state with `gameId='session-77'`
- **WHEN** the persist pipeline completes
- **THEN** the log SHALL be at `simulation-reports/encounter/session-77.jsonl`
- **AND** `replay-index.json` SHALL contain an entry with `replaySource: 'encounter'` and `path: 'encounter/session-77.jsonl'`

#### Scenario: Index file lives next to partitions

- **THEN** listing a populated `simulation-reports/` SHALL show `replay-index.json` beside the partition directories

### Requirement: Central Replay Index Reader

The reader SHALL load `simulation-reports/replay-index.json` as `readonly IReplayManifestEntry[]`. It SHALL skip entries with an unrecognized `replaySource` (forward compatibility) and log each skip at debug level via the engine logger. If the index is missing, it SHALL run the backfill scan and return its result.

#### Scenario: Reader returns typed entries

- **GIVEN** an index with one swarm and one quick entry
- **THEN** the reader SHALL return 2 entries that discriminate by `replaySource`

#### Scenario: Reader skips unrecognized variants

- **GIVEN** an index entry with `replaySource: 'lan-coop'`
- **THEN** the result SHALL omit it and a debug log SHALL name its `id`

#### Scenario: Missing index triggers backfill

- **GIVEN** no `simulation-reports/replay-index.json`
- **THEN** the reader SHALL run the backfill scan and return the scanned manifest

### Requirement: Central Replay Index Writer

The writer SHALL append one new entry to `replay-index.json`, creating the file if absent and preserving all existing entries. Writes SHALL be atomic: write a temp file, then rename it into place.

#### Scenario: Append preserves existing entries

- **GIVEN** an index of 100 entries
- **WHEN** one entry is appended
- **THEN** the index SHALL hold 101 entries with the original 100 unchanged

#### Scenario: Atomic write survives mid-write crash

- **WHEN** the writer is interrupted between temp-file write and rename
- **THEN** the original `replay-index.json` SHALL still hold its original 100 entries
- **AND** the temp file SHALL be discoverable for cleanup and never loaded by the reader

#### Scenario: Writer creates index if absent

- **GIVEN** no index file
- **THEN** writing one entry SHALL create the file with that single entry

### Requirement: Backfill Scan

The scan SHALL build `readonly IReplayManifestEntry[]` from both `simulation-reports/<source>/*.jsonl` and the legacy `simulation-reports/games/<timestamp>/*.jsonl`. For each file it SHALL stream only as many lines as needed:

- First event (SHALL be `GameCreated`): `bvTotal` = sum of `payload.units[].bv`, plus available source metadata. Encounter files take `encounterId`, `encounterName`, `templateType`, `playerForceSummary` and `opponentSummary` from `GameCreated.payload.encounterMeta`.
- Last `GameEnded`, if any: `winner` and `turns`. If `GameEnded.turns` is absent, `turns` = count of `turn_started` events, else `0`.

Legacy flat files SHALL be inferred as `ReplaySource.Swarm` with `batchTimestamp` = parent directory name. The scan SHALL be idempotent.

#### Scenario: Scan covers new partition layout

- **GIVEN** `simulation-reports/swarm/sim-1.jsonl`, `simulation-reports/quick/quick-9.jsonl` and `simulation-reports/encounter/session-77.jsonl`
- **THEN** the result SHALL contain one `ISwarmReplayManifestEntry` for `sim-1`, one `IQuickReplayManifestEntry` for `quick-9` and one `IEncounterReplayManifestEntry` for `session-77`

#### Scenario: Scan covers legacy flat layout

- **GIVEN** `simulation-reports/games/2026-05-01T10-00-00-000Z/sim-77.jsonl`
- **THEN** the result SHALL contain an `ISwarmReplayManifestEntry` for `sim-77` with `batchTimestamp='2026-05-01T10-00-00-000Z'`

#### Scenario: GameEnded.turns optionality fallback

- **GIVEN** a log whose `GameEnded` lacks `turns`
- **THEN** `entry.turns` SHALL equal the number of `turn_started` events, or `0` if there are none

#### Scenario: Scan is idempotent

- **THEN** two scans of an unchanged `simulation-reports/` SHALL return deep-equal arrays

#### Scenario: Encounter scan recovers metadata from GameCreated payload

- **GIVEN** `simulation-reports/encounter/session-77.jsonl` whose `GameCreated` has `payload.encounterMeta = { encounterId: 'enc-abc', encounterName: 'Foothold Strike', templateType: 'skirmish', playerForceSummary: 'Lance Alpha (4500 BV, 4 units)', opponentSummary: 'Generated Lance (~3000 BV)' }`
- **THEN** the entry SHALL have `encounterId === 'enc-abc'`, `encounterName === 'Foothold Strike'`, `templateType === ScenarioTemplateType.Skirmish`, `playerForceSummary === 'Lance Alpha (4500 BV, 4 units)'` and `opponentSummary === 'Generated Lance (~3000 BV)'`
- **AND** the scan SHALL NOT call `EncounterRepository.getEncounterById`

### Requirement: Replay Library Page

The Replay Library page SHALL be reachable from primary navigation, load the index on mount and list every entry with source metadata (swarm: `configName`/`seed`; quick: `aiVariant`; encounter: `encounterName`, `templateType` and force summaries). The filter strip SHALL have exactly six buttons in order `All`, `Swarm`, `Quick`, `PvP`, `Campaign`, `Encounter`, keyed `'all'` plus the five `ReplaySource` values. Encounter rows SHALL render `templateType ?? 'Custom'`. Clicking a row SHALL open the replay viewer with that entry's events loaded, with no file drag.

#### Scenario: Page loads and lists all entries

- **GIVEN** an index of 3 swarm, 2 quick and 1 encounter entries
- **THEN** the page SHALL render exactly 6 rows, each showing `id`, `createdAt`, `turns`, `winner` and `bvTotal`

#### Scenario: Source filter restricts list

- **GIVEN** the same index
- **WHEN** the Quick filter is selected
- **THEN** exactly 2 rows SHALL show, each with `aiVariant`

#### Scenario: Encounter filter shows encounter entries

- **GIVEN** the same index
- **WHEN** the Encounter filter is selected
- **THEN** exactly 1 row SHALL show `encounterName`, the template label (`'Custom'` when `templateType === null`) and the player and opponent summaries

#### Scenario: Filter button strip has six buttons

- **THEN** the strip SHALL contain exactly `All`, `Swarm`, `Quick`, `PvP`, `Campaign`, `Encounter` in that order

#### Scenario: Click opens replay viewer with events loaded

- **GIVEN** an encounter row with `path='encounter/session-77.jsonl'`
- **WHEN** the row is clicked
- **THEN** the viewer SHALL mount with that file's events loaded and SHALL NOT prompt for a file drag

### Requirement: Tactical Replay Timeline Controls

Replay timeline controls SHALL keep map state, combat feed, turn rail and unit inspectors in sync with the replay cursor.

#### Scenario: Replay cursor updates tactical shell

- **GIVEN** a loaded tactical replay
- **WHEN** the cursor moves to an event
- **THEN** the map SHALL show positions and overlays at that event, the feed SHALL highlight it, and the turn rail and inspectors SHALL reflect the cursor rather than live session state

#### Scenario: Playback controls are deterministic

- **GIVEN** the same event log and terrain source played start to end twice
- **THEN** unit positions, destroyed/withdrawn states, heat, visible pins and feed highlights SHALL match between runs

### Requirement: Tactical Replay Map Fidelity

Replay data SHALL carry or deterministically derive map radius, terrain/elevation grid, objective locations, replay-scoped pins and projection-relevant settings.

#### Scenario: Encounter replay restores battlefield

- **GIVEN** an encounter replay captured on a non-clear map
- **THEN** loading it SHALL restore the same radius, terrain/elevation, objectives and initial deployments
- **AND** rendering SHALL NOT fall back to a clear placeholder grid unless the original match used one

#### Scenario: Missing terrain source is explicit

- **GIVEN** a legacy replay without terrain source data
- **THEN** the viewer SHALL label terrain as reconstructed or unavailable and SHALL NOT imply unprovable fidelity

### Requirement: Replay Uses the Registered Authority Pipeline

Replay Library, cold recovery, snapshot hydration and live catch-up SHALL apply the same event validation, legacy-source attribution, upcast and projector registrations to a given history. A replay surface SHALL identify its source format/version, stream, branch, event range, schema-pipeline fingerprint, projector version and result digest.

#### Scenario: Replay and recovery inspect the same head

- **WHEN** Replay Library and cold recovery load the same authorized branch and revision
- **THEN** both SHALL apply the same pipeline and produce the same state digest and audience-safe projection digest

#### Scenario: Unsupported history is visible truthfully

- **WHEN** Replay Library meets unsupported or quarantined history
- **THEN** it SHALL show a blocked state with recovery guidance
- **AND** it SHALL NOT skip the event silently or present a partial replay as complete

#### Scenario: Unknown legacy source format is blocked

- **WHEN** a versionless event's source format and format version match no registered legacy adapter
- **THEN** Replay Library SHALL report typed unsupported history with the source identity and recovery guidance
- **AND** it SHALL NOT assume baseline v1 or rewrite the replay file

### Requirement: Development producer rule compatibility

The current writer and maximum reader SHALL use producer 3. It SHALL require a strict, complete battle rules block even for defaults. Its recorded rules and campaign deployment semantics SHALL remain fixed. A change to either requires a later producer version. Published releases 1 and 2 SHALL retain their original contracts. Historical facts SHALL remain reviewable wherever supported without adding inferred values. Explicit historical continuation SHALL require verified provenance and a supported unit family.

#### Scenario: A historical opening lacks recorded choices

- **WHEN** a reader reviews a supported historical opening
- **THEN** it reports “Rules not recorded” and leaves the original bytes unchanged
- **AND** a producer 2 stamp alone cannot authorize historical continuation

#### Scenario: A verified historical interactive shot

- **GIVEN** an external source verifies a producer 2 BattleMech opening from `d5b4184e848829c6f087996691178522d7d90f72`
- **WHEN** the explicit continuation reader resumes an interactive ranged attack
- **THEN** each pilot wound adds +1 and hull-down gives +2 even without cover
- **AND** the historical session preserves leg hits without redirecting or absorbing them
- **AND** the reader refuses to infer these calculations for a mixed-family opening or a provenance claim inside the recording

#### Scenario: An incomplete current opening claims defaults

- **WHEN** a required choice, seed, block or version is missing or unsupported for producer 3
- **THEN** the reader rejects it before continuing

#### Scenario: A public writer receives a private match

- **WHEN** a replay request names a reserved development or co-op match, supplies private condition or lacks the necessary server binding for campaign rules
- **THEN** the writer refuses it before writing a recording or changing the public index

#### Scenario: A reader predates the writer

- **WHEN** a client requests a stored game or joins a hosted session with an insufficient reader maximum
- **THEN** it receives a reload reason before receiving an incompatible opening
- **AND** a missing capability is treated as version 1
