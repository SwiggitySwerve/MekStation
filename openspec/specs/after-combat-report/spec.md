# after-combat-report Specification

## Purpose

Defines the pre-battle force summary and force comparison schemas and the batch (quick-sim) match statistics: the batch result schema, heat-shutdown and mech-destroyed frequencies, per-unit survival rate, base seed reporting, and the engine-layer match terminal state, outcome conservation and duration invariants.

**Superseded in part (2026-12-09).** This capability used to define the after-combat report as ACAR, a Battle-Value odds auto-resolve with placeholder salvage and a no-op campaign apply. That code (`src/lib/combat/acar.ts`) had no production caller and was deleted with its requirements; auto-resolve runs the full engine instead. The battle report that ships (`src/utils/gameplay/postBattleReport.ts`) is not specified here and has no living spec yet. A dedicated battle-report spec will take over the report scope of this capability.

## Requirements

### Requirement: Force Summary Schema

The after-combat-report system SHALL define an `IForceSummary` schema
that aggregates per-side force statistics used by the pre-battle
comparison panel and reusable elsewhere (post-battle reports, campaign
contracts).

#### Scenario: Force summary contains required fields

- **GIVEN** a configured 2-mech force with assigned pilots
- **WHEN** `deriveForceSummary(side, force)` is called
- **THEN** the returned `IForceSummary` SHALL contain `{side,
totalBV, totalTonnage, heatDissipation, avgGunnery, avgPiloting,
weaponDamagePerTurnPotential, spaSummary}`
- **AND** `side` SHALL be one of `GameSide.Player` or
  `GameSide.Opponent`

#### Scenario: BV aggregation

- **GIVEN** a force with two mechs of BV `{1820, 2100}`
- **WHEN** the summary is derived
- **THEN** `totalBV` SHALL equal 3920

#### Scenario: Tonnage aggregation

- **GIVEN** a force with two mechs of tonnage `{45, 55}`
- **WHEN** the summary is derived
- **THEN** `totalTonnage` SHALL equal 100

#### Scenario: Heat dissipation aggregation

- **GIVEN** a force where mech A has 12 single heat sinks (10 integral
  engine + 2 added) and mech B has 14 double heat sinks (10 engine +
  4 added)
- **WHEN** the summary is derived
- **THEN** `heatDissipation` SHALL equal `12 + 28 = 40` (singles × 1 +
  doubles × 2)

#### Scenario: Pilot skill averaging

- **GIVEN** two pilots with `{gunnery: 4, piloting: 5}` and `{gunnery:
3, piloting: 4}`
- **WHEN** the summary is derived
- **THEN** `avgGunnery` SHALL equal 3.5
- **AND** `avgPiloting` SHALL equal 4.5

#### Scenario: DPT potential aggregation

- **GIVEN** a force whose weapons sum to 45 damage per turn if every
  weapon fires at medium range without misses
- **WHEN** the summary is derived
- **THEN** `weaponDamagePerTurnPotential` SHALL equal 45
- **AND** no hit-probability factor SHALL be applied (this is
  potential, not expected)

#### Scenario: SPA summary aggregation

- **GIVEN** a force where two pilots have `"Sniper"` and one pilot has
  `"Marksman"`
- **WHEN** the summary is derived
- **THEN** `spaSummary` SHALL contain entries for both `"Sniper"` and
  `"Marksman"`
- **AND** the Sniper entry SHALL list both pilots' unit IDs
- **AND** the Marksman entry SHALL list the single pilot's unit ID

### Requirement: Force Comparison Schema

The after-combat-report system SHALL define an `IForceComparison`
schema wrapping two `IForceSummary` values with computed deltas,
`bvRatio`, and per-metric severity tiers used to render visual
warnings in the comparison panel.

#### Scenario: Comparison contains deltas and severity

- **GIVEN** two force summaries (player and opponent)
- **WHEN** `compareForces(player, opponent)` is called
- **THEN** the returned `IForceComparison` SHALL contain `{player,
opponent, deltas, bvRatio}`
- **AND** `deltas` SHALL contain entries for `totalBV`,
  `totalTonnage`, `heatDissipation`, `avgGunnery`, `avgPiloting`,
  `weaponDamagePerTurnPotential`
- **AND** each delta entry SHALL be shaped `{value: number, severity:
'low' | 'moderate' | 'high'}`

#### Scenario: Delta value is player minus opponent

- **GIVEN** `player.totalBV = 5325` and `opponent.totalBV = 5000`
- **WHEN** the comparison is computed
- **THEN** `deltas.totalBV.value` SHALL equal 325 (positive means
  player advantage)

#### Scenario: Gunnery delta inverts sign (lower is better)

- **GIVEN** `player.avgGunnery = 3.5` and `opponent.avgGunnery = 4.0`
- **WHEN** the comparison is computed
- **THEN** `deltas.avgGunnery.value` SHALL equal `-0.5` in raw
  arithmetic (player − opponent)
- **AND** the severity SHALL be assessed on the absolute value
- **AND** the rendered badge SHALL show the player side as having the
  advantage (lower gunnery wins)

#### Scenario: BV ratio calculation

- **GIVEN** `player.totalBV = 5000` and `opponent.totalBV = 4000`
- **WHEN** the comparison is computed
- **THEN** `bvRatio` SHALL equal 1.25 (= 5000 / 4000)

### Requirement: Severity Tier Thresholds

The comparison SHALL assign each delta a severity tier using
documented thresholds so the UI can render warning accents
consistently.

#### Scenario: BV severity tiers

- **GIVEN** `bvRatio = 1.30`
- **WHEN** severity is assigned
- **THEN** `deltas.totalBV.severity` SHALL equal `"high"`

- **GIVEN** `bvRatio = 1.15`
- **WHEN** severity is assigned
- **THEN** `deltas.totalBV.severity` SHALL equal `"moderate"`

- **GIVEN** `bvRatio = 1.05`
- **WHEN** severity is assigned
- **THEN** `deltas.totalBV.severity` SHALL equal `"low"`

#### Scenario: Tonnage severity based on percentage

- **GIVEN** `player.totalTonnage = 100`, `opponent.totalTonnage = 125`
  (25% delta vs max 125)
- **WHEN** severity is assigned
- **THEN** `deltas.totalTonnage.severity` SHALL equal `"high"` (> 20%)

- **GIVEN** tonnage delta is 15% vs max
- **WHEN** severity is assigned
- **THEN** `deltas.totalTonnage.severity` SHALL equal `"moderate"`

- **GIVEN** tonnage delta is 5% vs max
- **WHEN** severity is assigned
- **THEN** `deltas.totalTonnage.severity` SHALL equal `"low"`

#### Scenario: Pilot skill severity

- **GIVEN** `|avgGunnery delta| = 1.2`
- **WHEN** severity is assigned
- **THEN** `deltas.avgGunnery.severity` SHALL equal `"high"`

- **GIVEN** `|avgPiloting delta| = 0.6`
- **WHEN** severity is assigned
- **THEN** `deltas.avgPiloting.severity` SHALL equal `"moderate"`

#### Scenario: DPT severity thresholds

- **GIVEN** DPT delta of 30% vs max
- **WHEN** severity is assigned
- **THEN** `deltas.weaponDamagePerTurnPotential.severity` SHALL equal
  `"high"`

- **GIVEN** DPT delta of 18% vs max
- **WHEN** severity is assigned
- **THEN** `deltas.weaponDamagePerTurnPotential.severity` SHALL equal
  `"moderate"`

### Requirement: Partial Force Summary Handling

`deriveForceSummary` SHALL produce a best-effort summary when one side
is only partially configured (e.g., missing pilots, invalid unit IDs),
skipping invalid entries rather than throwing.

#### Scenario: Invalid unit IDs skipped

- **GIVEN** a force with two valid units and one unknown unit ID
- **WHEN** the summary is derived
- **THEN** the summary SHALL aggregate across the two valid units
- **AND** `warnings` SHALL include `"Force contains unknown units"`
- **AND** no exception SHALL be thrown

#### Scenario: Missing pilot falls back to default skill

- **GIVEN** a force with one pilotless unit
- **WHEN** the summary is derived
- **THEN** the pilotless unit SHALL contribute the default skill
  values (`gunnery: 4`, `piloting: 5`) to the averages
- **AND** `warnings` SHALL include `"Unit has no assigned pilot"`

#### Scenario: Empty force returns zero summary

- **GIVEN** an empty force (no units)
- **WHEN** the summary is derived
- **THEN** all numeric fields SHALL equal 0
- **AND** `spaSummary` SHALL be an empty array
- **AND** no exception SHALL be thrown

### Requirement: Batch Result Schema

The after-combat-report system SHALL define an `IBatchResult` schema
that aggregates N `IPostBattleReport` samples produced by the Quick
Resolve Monte Carlo runner, plus an `IBatchOutcome` per-run entry that
retains per-run metadata alongside its report.

#### Scenario: IBatchResult contains required top-level fields

- **GIVEN** a completed Quick Resolve batch with 100 runs
- **WHEN** `aggregateBatchOutcomes` derives the result
- **THEN** the `IBatchResult` SHALL contain `{totalRuns, erroredRuns,
baseSeed, winProbability, turnCount, heatShutdownFrequency,
mechDestroyedFrequency, perUnitSurvival, mostLikelyOutcome}`
- **AND** `winProbability` SHALL be shaped `{player: number, opponent:
number, draw: number}` with values in `[0, 1]`
- **AND** `turnCount` SHALL be shaped `{mean, median, p25, p75, p90,
min, max}` (all numbers)

#### Scenario: IBatchOutcome wraps one report

- **GIVEN** one run inside a batch
- **WHEN** the run completes
- **THEN** the corresponding `IBatchOutcome` SHALL contain `{runIndex,
seed, report: IPostBattleReport, durationMs}`
- **AND** `runIndex` SHALL be the 0-based ordinal
- **AND** `seed` SHALL equal `baseSeed + runIndex`

#### Scenario: IBatchOutcome marks errored runs

- **GIVEN** a run that throws during resolution
- **WHEN** the batch runner captures the error
- **THEN** the `IBatchOutcome` SHALL contain `{runIndex, seed, error:
string, durationMs}` and SHALL NOT contain a `report` field
- **AND** aggregation SHALL skip error entries when computing
  probabilities

### Requirement: Heat Shutdown Frequency

The batch result SHALL expose `heatShutdownFrequency: {player: number,
opponent: number}` expressing the fraction of successful runs in which
any unit on that side shut down due to heat at least once during the
match.

#### Scenario: Frequency derived from per-unit heat problems

- **GIVEN** a batch of 100 runs where 18 matches had at least one
  Player heat shutdown
- **WHEN** the batch aggregates
- **THEN** `heatShutdownFrequency.player` SHALL equal 0.18

#### Scenario: Multiple shutdowns in one match count once

- **GIVEN** a single match where three Player units each shut down once
- **WHEN** aggregation runs
- **THEN** that match SHALL increment the shutdown counter by 1 (not 3)

### Requirement: Mech Destroyed Frequency

The batch result SHALL expose `mechDestroyedFrequency: {player: number,
opponent: number}` expressing the fraction of successful runs in which
at least one unit on that side was destroyed.

#### Scenario: Any-unit-destroyed counts as 1

- **GIVEN** 50 runs where exactly one Player mech was destroyed and 20
  runs where two Player mechs were destroyed
- **WHEN** aggregation runs across a 100-run batch
- **THEN** `mechDestroyedFrequency.player` SHALL equal 0.70
- **AND** the counter SHALL NOT double-count matches with multiple
  destroyed units

### Requirement: Per-Unit Survival Rate

The batch result SHALL expose `perUnitSurvival: Record<string, number>`
mapping each unit id in the original encounter to the fraction of
successful runs in which that unit ended the match not destroyed.

#### Scenario: Survival rate by unit id

- **GIVEN** unit `"p1-atlas"` was not destroyed in 72 of 100 successful
  runs
- **WHEN** aggregation runs
- **THEN** `perUnitSurvival["p1-atlas"]` SHALL equal 0.72

#### Scenario: Destroyed unit always has zero survival

- **GIVEN** unit `"op1-locust"` was destroyed in all 100 runs
- **WHEN** aggregation runs
- **THEN** `perUnitSurvival["op1-locust"]` SHALL equal 0.0

### Requirement: Base Seed Reporting

The batch result SHALL include `baseSeed: number` so the caller can
reproduce the entire batch by re-invoking `runBatch` with the same seed
and run count.

#### Scenario: baseSeed round-trips

- **GIVEN** a batch completed with `baseSeed = 9183`
- **WHEN** `runBatch(config, { runs: 100, baseSeed: 9183 })` is invoked
  a second time
- **THEN** the second `IBatchResult` SHALL deep-equal the first

### Requirement: Match Terminal State Closed Enum (Engine Layer)

The simulation engine SHALL emit a `MatchTerminalState` field on every equivalent runner output. It SHALL retain exactly seven values: `player_victory`, `opfor_victory`, `draw`, `mutual_destruction`, `timeout`, `forfeit`, and `withdrawal`.

The classifier SHALL retain explicit forfeit and withdrawal precedence. A critical-anomaly halt SHALL classify as `draw`. Otherwise it SHALL honor the existing resolved winner, including objective victories with operational units on both sides, before testing the turn limit. Without a decisive winner it SHALL preserve mutual-destruction and one-sided-elimination classification.

`timeout` SHALL mean an unresolved match with operational units on both sides that reaches the **effective configured turn limit, bounded by the engine ceiling**. The effective limit SHALL be `min(config.turnLimit, MAX_TURNS)` for a positive configured limit and `MAX_TURNS` otherwise. `MAX_TURNS` remains 100; timeout is no longer restricted to reaching 100 turns. An unresolved stop before that limit SHALL classify as `draw`.

#### Scenario: Short configured limit

- **GIVEN** a configured turn limit of 3 and operational units on both sides
- **WHEN** the unresolved runner stops at turn 3
- **THEN** its terminal state SHALL be `timeout`

#### Scenario: Ceiling bounds unlimited and excessive configurations

- **GIVEN** a nonpositive configured limit or a configured limit above 100
- **WHEN** an unresolved match reaches turn 100 with operational units on both sides
- **THEN** its terminal state SHALL be `timeout`

#### Scenario: Objective victory beats timeout

- **GIVEN** either side wins an objective while both sides retain operational units
- **WHEN** the winner is resolved before or at the effective limit
- **THEN** the terminal state SHALL be `player_victory` or `opfor_victory` matching that winner
- **AND** it SHALL NOT be `timeout` or `draw`

#### Scenario: Critical halt is distinct from timeout

- **GIVEN** a run halted by a critical anomaly without a resolved victory
- **WHEN** its terminal state is determined
- **THEN** it SHALL be `draw`, including when the halt coincides with the effective limit
- **AND** its existing halt flag and aborted terminal event SHALL remain unchanged

#### Scenario: Destruction and explicit exits retain their meanings

- **GIVEN** an elimination, mutual destruction, explicit forfeit, or explicit withdrawal
- **WHEN** its terminal state is determined
- **THEN** the existing terminal value and explicit-exit precedence SHALL be retained
- **AND** exactly one terminal value SHALL be assigned

### Requirement: Match Outcome Conservation Invariants

The engine SHALL preserve conservation of unit and pilot fates. Each side's destroyed, survived, and withdrawn unit counts SHALL sum to its starting roster, with each unit counted once. Pilot terminal counts SHALL sum to the pilot roster, and KIA counts SHALL equal unit-destruction events attributed to pilot death or head destruction, globally and per side.

#### Scenario: Elimination victory conserves unit fates

- **GIVEN** a destruction-based player victory
- **WHEN** unit fates are counted
- **THEN** at least one player unit SHALL remain operational and the opfor roster SHALL be destroyed or withdrawn

#### Scenario: Objective victory preserves both surviving rosters

- **GIVEN** an objective victory with operational units on both sides
- **WHEN** unit fates are counted
- **THEN** those survivors SHALL remain survived and SHALL NOT be counted as destroyed or withdrawn to fit the victory classification

#### Scenario: Mutual destruction has no survivors

- **GIVEN** a nonempty starting roster on each side and mutual destruction
- **WHEN** unit fates are counted
- **THEN** both sides SHALL have zero survivors

### Requirement: Match Duration Bounded by Engine Ceiling

The runner's turn count SHALL remain at or below `MAX_TURNS = 100`, and SHALL NOT exceed the effective configured turn limit. Aggregated turn counts SHALL reconcile with this bound. Reaching the ceiling SHALL NOT override an objective victory, elimination, mutual destruction, or critical halt.

#### Scenario: Unresolved match reaches the ceiling

- **GIVEN** an unresolved match with operational units on both sides and an effective limit of 100
- **WHEN** the runner reaches turn 100 without a critical halt
- **THEN** its terminal state SHALL be `timeout`

#### Scenario: Resolved match on the last permitted turn

- **GIVEN** a victory or mutual destruction on the effective limit
- **WHEN** the runner records its result
- **THEN** it SHALL preserve that resolved terminal classification within the duration bound
