# after-combat-report Specification

## Purpose

Defines pre-battle force summary and comparison rules, quick-sim batch statistics (result schema, heat-shutdown and destruction frequencies, per-unit survival, base seed), and the engine's match terminal state, outcome conservation and duration invariants. The shipped battle report (`src/utils/gameplay/postBattleReport.ts`) is out of scope.

## Requirements

### Requirement: Force Summary Schema

The system SHALL define `IForceSummary` = `{side, totalBV, totalTonnage, heatDissipation, avgGunnery, avgPiloting, weaponDamagePerTurnPotential, spaSummary}` from `deriveForceSummary(side, force)`, with `side` `GameSide.Player` or `GameSide.Opponent`. BV and tonnage SHALL sum; heat dissipation SHALL be singles × 1 + doubles × 2; skills SHALL average; damage-per-turn potential SHALL sum every weapon at medium range with no hit probability applied; `spaSummary` SHALL list each SPA with the unit ids of pilots holding it.

#### Scenario: Force summary contains required fields

- **THEN** a 2-mech force's summary has every field above

#### Scenario: BV aggregation

- **THEN** BV 1820 + 2100 = 3920

#### Scenario: Tonnage aggregation

- **THEN** 45 + 55 = 100

#### Scenario: Heat dissipation aggregation

- **THEN** 12 singles + 14 doubles = 12 + 28 = 40

#### Scenario: Pilot skill averaging

- **THEN** 4/5 and 3/4 average to gunnery 3.5, piloting 4.5

#### Scenario: DPT potential aggregation

- **THEN** weapons totalling 45 at medium range give 45, unweighted by hit chance

#### Scenario: SPA summary aggregation

- **THEN** two Sniper pilots and one Marksman pilot give a Sniper entry with both unit ids and a Marksman entry with one

### Requirement: Force Comparison Schema

`compareForces(player, opponent)` SHALL return `IForceComparison` = `{player, opponent, deltas, bvRatio}`, where `deltas` covers `totalBV`, `totalTonnage`, `heatDissipation`, `avgGunnery`, `avgPiloting`, `weaponDamagePerTurnPotential`, each `{value: player − opponent, severity: 'low' | 'moderate' | 'high'}`. Skill severity SHALL use the absolute delta, and lower skill SHALL render as the player's advantage.

#### Scenario: Comparison contains deltas and severity

- **THEN** the result has all four fields and a delta per metric

#### Scenario: Delta value is player minus opponent

- **THEN** BV 5325 vs 5000 gives +325 (player advantage)

#### Scenario: Gunnery delta inverts sign (lower is better)

- **THEN** gunnery 3.5 vs 4.0 gives −0.5, rated on |−0.5|, shown as player advantage

#### Scenario: BV ratio calculation

- **THEN** 5000 vs 4000 gives `bvRatio` 1.25

### Requirement: Severity Tier Thresholds

The comparison SHALL use the highest matching tier below, defaulting to low. Percentage gaps divide the absolute difference by the larger absolute value, with zero for two zeros. The BV ratio divides the larger BV by the smaller, defaulting to 1 if the smaller is zero.

| Measure | Moderate | High |
| --- | --- | --- |
| BV ratio | ≥ 1.10 | > 1.25 |
| Tonnage gap | ≥ 10% | ≥ 20% |
| Damage per turn gap | ≥ 15% | ≥ 25% |
| Heat dissipation gap | ≥ 15% | ≥ 30% |
| Absolute gunnery or piloting difference | ≥ 0.5 | ≥ 1 |

#### Scenario: BV severity tiers

- **THEN** ratios of 1.05, 1.25 and 1.30 are low, moderate and high respectively

#### Scenario: Tonnage severity based on percentage

- **THEN** 100 vs 125 (20% of max) is high; 15% moderate; 5% low

#### Scenario: Pilot skill severity

- **THEN** |gunnery delta| 1.2 is high; |piloting delta| 0.6 moderate

#### Scenario: DPT severity thresholds

- **THEN** 30% is high; 18% moderate

### Requirement: Partial Force Summary Handling

`deriveForceSummary` SHALL never throw on partial forces: unknown unit ids are skipped with warning "Force contains unknown units"; pilotless units count as gunnery 4 / piloting 5 with warning "Unit has no assigned pilot"; an empty force gives all zeros and an empty `spaSummary`.

#### Scenario: Invalid unit IDs skipped

- **THEN** two valid units plus one unknown aggregate the two and warn

#### Scenario: Missing pilot falls back to default skill

- **THEN** a pilotless unit contributes 4/5 and warns

#### Scenario: Empty force returns zero summary

- **THEN** no units gives zeros and an empty `spaSummary`

### Requirement: Batch Result Schema

The system SHALL aggregate Quick Resolve runs into `IBatchResult` = `{totalRuns, erroredRuns, baseSeed, winProbability {player, opponent, draw} in [0,1], turnCount {mean, median, p25, p75, p90, min, max}, heatShutdownFrequency, mechDestroyedFrequency, perUnitSurvival, mostLikelyOutcome}`. Each run SHALL produce `IBatchOutcome` `{runIndex (0-based), seed = baseSeed + runIndex, report, durationMs}`, or `{runIndex, seed, error, durationMs}` with no `report` when it throws; errored runs SHALL be excluded from probabilities.

#### Scenario: IBatchResult contains required top-level fields

- **THEN** a 100-run batch result has every field with the shapes above

#### Scenario: IBatchOutcome wraps one report

- **THEN** each run records its index, seed `baseSeed + runIndex`, report, and duration

#### Scenario: IBatchOutcome marks errored runs

- **THEN** a throwing run records `error` instead of `report` and is skipped in aggregation

### Requirement: Heat Shutdown Frequency

`heatShutdownFrequency {player, opponent}` SHALL be the fraction of successful runs in which any unit of that side shut down from heat at least once; each match counts at most once.

#### Scenario: Frequency derived from per-unit heat problems

- **THEN** 18 of 100 matches with a player shutdown gives 0.18

#### Scenario: Multiple shutdowns in one match count once

- **THEN** three player shutdowns in one match count 1

### Requirement: Mech Destroyed Frequency

`mechDestroyedFrequency {player, opponent}` SHALL be the fraction of successful runs in which at least one unit of that side was destroyed; each match counts at most once.

#### Scenario: Any-unit-destroyed counts as 1

- **THEN** 50 runs with one loss and 20 with two, of 100, give 0.70

### Requirement: Per-Unit Survival Rate

`perUnitSurvival: Record<string, number>` SHALL map each encounter unit id to the fraction of successful runs it ended not destroyed.

#### Scenario: Survival rate by unit id

- **THEN** "p1-atlas" surviving 72 of 100 gives 0.72

#### Scenario: Destroyed unit always has zero survival

- **THEN** "op1-locust" destroyed in all runs gives 0.0

### Requirement: Base Seed Reporting

The batch result SHALL include `baseSeed` so `runBatch` with the same seed and run count reproduces it exactly.

#### Scenario: baseSeed round-trips

- **THEN** rerunning `runBatch(config, { runs: 100, baseSeed: 9183 })` returns a deep-equal result

### Requirement: Match Terminal State Closed Enum (Engine Layer)

The engine SHALL emit `MatchTerminalState` on every runner output, from exactly `player_victory`, `opfor_victory`, `draw`, `mutual_destruction`, `timeout`, `forfeit`, `withdrawal`. Classification order: explicit forfeit and withdrawal first; a critical-anomaly halt is `draw`; then the resolved winner (including objective victories with survivors on both sides); then mutual destruction or one-sided elimination; then `timeout` when an unresolved match with operational units on both sides reaches the effective limit = `min(config.turnLimit, MAX_TURNS)` for a positive configured limit, else `MAX_TURNS` (100). An unresolved stop before that limit is `draw`.

#### Scenario: Short configured limit

- **THEN** limit 3, both sides operational, unresolved at turn 3 is `timeout`

#### Scenario: Ceiling bounds unlimited and excessive configurations

- **THEN** a nonpositive limit or one above 100 times out at turn 100

#### Scenario: Objective victory beats timeout

- **THEN** an objective win at or before the limit with survivors on both sides is the matching victory, never `timeout` or `draw`

#### Scenario: Critical halt is distinct from timeout

- **THEN** a critical-anomaly halt without a victory is `draw`, even at the limit, and keeps its halt flag and aborted terminal event

#### Scenario: Destruction and explicit exits retain their meanings

- **THEN** elimination, mutual destruction, forfeit, and withdrawal keep their values and precedence, with exactly one value assigned

### Requirement: Match Outcome Conservation Invariants

The engine SHALL conserve fates: each side's destroyed + survived + withdrawn units SHALL equal its starting roster, each unit counted once; pilot terminal counts SHALL sum to the pilot roster; KIA counts SHALL equal unit destructions attributed to pilot death or head destruction, globally and per side.

#### Scenario: Elimination victory conserves unit fates

- **THEN** a destruction-based player victory leaves at least one player unit operational and every opfor unit destroyed or withdrawn

#### Scenario: Objective victory preserves both surviving rosters

- **THEN** survivors on both sides stay survived, never recounted as destroyed or withdrawn

#### Scenario: Mutual destruction has no survivors

- **THEN** both sides have zero survivors

### Requirement: Match Duration Bounded by Engine Ceiling

Turn count SHALL stay ≤ `MAX_TURNS` (100) and ≤ the effective configured limit, aggregates SHALL reconcile with that bound, and reaching the ceiling SHALL NOT override an objective victory, elimination, mutual destruction, or critical halt.

#### Scenario: Unresolved match reaches the ceiling

- **THEN** an unresolved match reaching turn 100 (limit 100, no halt) is `timeout`

#### Scenario: Resolved match on the last permitted turn

- **THEN** a victory or mutual destruction on the limit turn keeps that classification
