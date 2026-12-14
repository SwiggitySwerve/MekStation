# simulation-system Specification

## Purpose

Headless simulation and AI: the full combat pipeline in simulation runs, seeded determinism, bot targeting, heat, weapon and movement scoring, AI difficulty tiers (pathfinding, resource planning, lance coordination, objectives, jump/ECM/vision), engine event and turn contracts, and the batch, swarm and CI tooling built on them.

## Requirements
### Requirement: Replace applySimpleDamage with Full CombatResolver Pipeline

The simulation runner SHALL resolve attacks through the same `CombatResolver` pipeline as the interactive engine, not `applySimpleDamage()`.

#### Scenario: Simulation uses CombatResolver for weapon attacks

- **WHEN** the runner resolves a weapon attack
- **THEN** it SHALL call `CombatResolver.resolveWeaponAttack()` and run the full pipeline (armor → structure → transfer → critical → cascade)

#### Scenario: Simulation damage matches interactive damage

- **WHEN** identical attacks run in the simulation and the interactive engine with one seed
- **THEN** damage results and event sequences SHALL be identical

#### Scenario: Simulation applies all damage events

- **WHEN** `CombatResolver` returns events
- **THEN** the simulation SHALL apply all of them (DamageApplied, CriticalHitRolled, AmmoExplosion, PilotHit, UnitDestroyed) to its state

### Requirement: Physical Attack AI Decisions

In the physical attack phase the AI SHALL weigh punch, kick, charge, DFA and push by to-hit probability, potential damage and PSR risk, and resolve chosen attacks through `CombatResolver.resolvePhysicalAttack()`, applying all resulting events.

#### Scenario: AI considers physical attacks

- **WHEN** the physical attack phase begins
- **THEN** the AI SHALL evaluate each physical attack type on to-hit, damage and PSR risk

#### Scenario: AI executes physical attack

- **WHEN** the AI chooses a physical attack
- **THEN** it SHALL resolve through `CombatResolver.resolvePhysicalAttack()` and apply all events

#### Scenario: AI respects physical attack restrictions

- **THEN** the AI SHALL NOT punch with an arm that fired weapons
- **AND** SHALL NOT kick with a leg whose hip actuator is destroyed

### Requirement: PSR Resolution in Simulation

The runner SHALL resolve every triggered piloting skill roll (20+ damage, critical hit, physical attack, terrain and so on) through the piloting-skill-rolls system, invoking fall mechanics on failure.

#### Scenario: PSR resolved during simulation turn

- **WHEN** a PSR is triggered
- **THEN** it SHALL be resolved, and a failure SHALL invoke fall mechanics

#### Scenario: Multiple PSRs in a phase

- **WHEN** several PSRs are queued in one phase
- **THEN** they SHALL resolve in order, and the first failure SHALL cause a fall and clear the rest

### Requirement: SeededRandom for All Combat Randomness

All combat randomness SHALL flow through `SeededRandom`, as SHALL force generation, pilot synthesis and AI variant selection, each seeded from the per-run seed (`baseSeed + runIndex`).

#### Scenario: Simulation uses SeededRandom for combat rolls

- **WHEN** attacks, criticals, PSRs and other random events resolve
- **THEN** every roll SHALL use `SeededRandom` (or an injected `DiceRoller` backed by it), and one seed SHALL give identical results

#### Scenario: Swarm runs are seed-deterministic end to end

- **GIVEN** `--config <path> --seed 42 --runs 10` run twice
- **THEN** the output JSON and the `participants` payload SHALL be byte-identical
- **AND** every per-run `chassisId`, `pilotId`, `gunnery` and `piloting` SHALL match

#### Scenario: Per-run seed derivation is deterministic

- **GIVEN** `baseSeed = 100` and `runs = 5`
- **THEN** run seeds SHALL be 100-104, and each seed/index pair SHALL always give the same force, pilots, map and outcome

### Requirement: Turn Loop Phase Expansion

A simulation turn SHALL run Initiative → Movement → WeaponAttack → PhysicalAttack → Heat → End.

#### Scenario: Physical attack phase in simulation turn loop

- **THEN** PhysicalAttack SHALL run between WeaponAttack and Heat

### Requirement: Victory Condition Checks with New Combat Effects

Victory SHALL be checked after destruction by critical cascade or ammo explosion, and after pilot death.

#### Scenario: Unit destroyed by critical hit cascade

- **WHEN** an engine-critical cascade or ammo explosion destroys a unit
- **THEN** the destruction SHALL be detected and victory checked

#### Scenario: Pilot killed ends unit participation

- **WHEN** a pilot dies from a cockpit hit or failed consciousness roll
- **THEN** the unit SHALL be inoperable and victory checked

### Requirement: Bot Target Prioritization by Threat and Kill Probability

`BotPlayer` SHALL pick the target with the highest composite score, not at random:

```
threatScore = totalWeaponDamagePerTurn * remainingHpFraction / max(gunneryModifier, 1)
killProbability = clamp(1 - (toHitTN / 12), 0, 1)
compositeScore = threatScore * killProbability
```

`toHitTN` is estimated from attacker gunnery, range bracket and firing-arc modifier to the target hex. Ties SHALL be broken with the injected `SeededRandom`.

#### Scenario: Bot picks high-damage target over crippled light mech

- **GIVEN** an undamaged Atlas AS7-D (15 damage/turn) and a light mech at 20% armor (4 damage/turn) at equal range
- **WHEN** `BotPlayer.playAttackPhase` runs
- **THEN** `AttackDeclared` SHALL target the Atlas, reproducibly for a seed

#### Scenario: Bot favors easier kill when threats are comparable

- **GIVEN** equal threat, target A at TN 8 and target B at TN 11
- **THEN** the bot SHALL pick A

#### Scenario: Bot handles a single target without divide-by-zero

- **GIVEN** exactly one valid target
- **THEN** the bot SHALL pick it without tie-breaking, and scoring SHALL NOT throw for zero-heat energy weapons

#### Scenario: Bot returns null when no valid targets exist

- **GIVEN** every enemy destroyed or beyond maximum weapon range
- **THEN** `playAttackPhase` SHALL return `null` without throwing

### Requirement: Bot Firing-Arc Awareness

`BotPlayer` SHALL exclude weapons that cannot bear on the target hex given facing and torso twist, using `calculateFiringArc` (`src/utils/gameplay/firingArc.ts`) against each weapon's mounted arc.

#### Scenario: Rear-mounted weapon fires when target is behind attacker

- **GIVEN** a rear-mounted medium laser and a target in the rear arc
- **THEN** the rear laser SHALL fire and forward-mounted weapons SHALL NOT be selected for that target

#### Scenario: Torso twist shifts available forward weapons

- **GIVEN** an attacker facing north, a target one hex-side east and a pending right torso twist
- **THEN** forward-arc weapons SHALL be included and the attack SHALL record the twist

#### Scenario: Target fully outside all weapon arcs yields empty fire list

- **GIVEN** all weapons front-mounted, the target directly behind and no twist available
- **THEN** the candidate list SHALL be empty and `playAttackPhase` SHALL return `null`

### Requirement: Bot Heat Management Weapon Culling

`BotPlayer` SHALL project post-attack heat as `currentHeat + movementHeat + sum(candidateWeaponHeat)`. While it exceeds `IBotBehavior.safeHeatThreshold` (default 13), weapons SHALL be dropped one at a time, lowest damage-per-heat first, until it is at or below threshold or the list is empty.

#### Scenario: Bot drops PPC when firing full loadout would shut down

- **GIVEN** current heat 10, movement heat 0, candidates {PPC: 10 heat / 10 damage, Medium Laser: 3 / 5, Small Laser: 1 / 3}, threshold 13
- **WHEN** heat management runs
- **THEN** projected heat starts at 24. Removing the PPC leaves 14, so the Medium Laser also drops. Only the Small Laser fires, at projected heat 11.

#### Scenario: Bot fires full loadout when cool

- **GIVEN** the same weapons, current heat 3, movement heat 0 and threshold 17
- **THEN** all three SHALL fire because `3 + 10 + 3 + 1 = 17` meets the threshold exactly

#### Scenario: Bot fires nothing when no weapon subset fits budget

- **GIVEN** current heat 12, cheapest weapon 5 heat, threshold 13
- **THEN** every weapon SHALL be culled and `playAttackPhase` SHALL return `null`

### Requirement: Bot Weapon Ordering by Damage-per-Heat and Range Bracket

`BotPlayer` SHALL order candidates by `damage / max(heat, 1)` descending, so heat culling keeps the most efficient. Equal ratios SHALL prefer Short over Medium over Long bracket. A weapon with the target inside its `minRange` SHALL be skipped when another weapon can fire without a minimum-range penalty.

#### Scenario: Short-range efficient weapon beats long-range inefficient weapon

- **GIVEN** {Medium Laser: 5 / 3 = 1.67, LRM-10: 6 / 4 = 1.5} and a target at 5 hexes
- **THEN** the Medium Laser SHALL come first, and the LRM-10 SHALL be culled first

#### Scenario: LRM skipped at minimum range when alternative exists

- **GIVEN** a target at 2 hexes and {LRM-10 (minRange 6), Medium Laser}
- **THEN** the LRM-10 SHALL be excluded and the Medium Laser SHALL fire

#### Scenario: Energy weapon with zero heat does not divide by zero

- **GIVEN** a weapon with `heat = 0` (some legacy definitions)
- **THEN** it SHALL score `damage / max(heat, 1)`, the same as a 1-heat weapon of equal damage

### Requirement: Bot Movement Positioning Maintains Line of Sight

`MoveAI` SHALL pick the highest-scoring destination, not a random one, with these terms:

- `+1000` if any non-destroyed enemy has line of sight to the destination (`src/utils/gameplay/lineOfSight.ts`)
- `+500` if the highest-threat target (Target Prioritization) is in the resulting forward arc
- `-100 * hexDistance` to the nearest enemy
- `-1 * heatGenerated`

Ties SHALL be broken with the injected `SeededRandom`.

#### Scenario: Bot prefers hex with line of sight over blind hex

- **GIVEN** move A ends with LoS to one enemy and move B ends behind a building with none
- **THEN** `MoveAI.selectMove` SHALL pick A, reproducibly for a seed

#### Scenario: Bot rotates to face highest-threat target

- **GIVEN** two moves to one hex, facing 0 putting the top threat forward and facing 3 putting it to the rear
- **THEN** facing 0 SHALL score higher (+500) and be committed

#### Scenario: Bot closes distance when all enemies are far away

- **GIVEN** every enemy beyond maximum weapon range
- **THEN** moves that reduce distance to the nearest enemy SHALL score higher and the bot SHALL advance

#### Scenario: Jump move selected when it restores LoS around blocking terrain

- **GIVEN** a hill blocking LoS, a walk that stays behind it and a jump that clears it (Jump already chosen as movement type)
- **THEN** the jump SHALL score higher (+1000 outweighs its heat) and be committed

### Requirement: Bot Behavior Configuration Extension

`IBotBehavior.safeHeatThreshold` SHALL default to `13`, the canonical +2 to-hit heat level. Values outside `[0, 30]` SHALL be clamped at load with a logged warning.

#### Scenario: Default behavior uses canonical threshold

- **THEN** a `BotPlayer` without an override SHALL use `13`

#### Scenario: Custom threshold overrides default

- **GIVEN** `{ safeHeatThreshold: 8 }`
- **THEN** the bot SHALL drop any weapon that pushes projected heat above 8

#### Scenario: Out-of-range threshold is clamped

- **GIVEN** `safeHeatThreshold: 50`
- **THEN** it SHALL be clamped to `30` with a warning describing the clamp

### Requirement: Bot Determinism Under SeededRandom

All AI randomness (target and move tie-breaks, exploration fallbacks) SHALL use the injected `SeededRandom`; no AI module SHALL call `Math.random()`.

#### Scenario: Same seed produces identical decisions across runs

- **GIVEN** two identically seeded `BotPlayer`s with identical inputs
- **WHEN** `playMovementPhase` and `playAttackPhase` run in sequence
- **THEN** they SHALL emit byte-identical events over 100 consecutive turns

#### Scenario: Lint enforcement catches Math.random usage

- **WHEN** `Math.random()` is added under `src/simulation/ai/`
- **THEN** the `no-restricted-globals` lint rule SHALL report an error

### Requirement: Batch Monte Carlo Runner

The simulation system SHALL expose a `QuickResolveService.runBatch(config,
options)` that executes `GameEngine.runToCompletion()` N times with
deterministic seed variation and collects the per-run outcomes into an
`IBatchOutcome[]`.

#### Scenario: Batch runs the requested number of sessions

- **GIVEN** a valid `IGameConfig` and `options = { runs: 100, baseSeed:
42 }`
- **WHEN** `QuickResolveService.runBatch(config, options)` is invoked
- **THEN** `GameEngine.runToCompletion` SHALL be called 100 times
- **AND** the returned `IBatchOutcome[]` SHALL contain 100 entries
  (including entries for runs that errored)

#### Scenario: Seed variation produces distinct outcomes

- **GIVEN** `options = { runs: 5, baseSeed: 42 }`
- **WHEN** the batch runs
- **THEN** run `i` SHALL use `seed = baseSeed + i` (so runs use seeds
  42, 43, 44, 45, 46)
- **AND** each run SHALL have its own fresh `DiceRoller` instance
- **AND** no two runs SHALL share `SeededRandom` state

#### Scenario: Batch reproducibility

- **GIVEN** identical `config` and `options = { runs: 10, baseSeed: 42
}` across two invocations
- **WHEN** both batches complete
- **THEN** the two resulting `IBatchResult` objects SHALL be deeply
  equal
- **AND** each `IBatchOutcome.report` SHALL match position-for-position

#### Scenario: Default run count applied

- **GIVEN** `options.runs` is omitted
- **WHEN** `runBatch` is invoked
- **THEN** the default `runs = 100` SHALL be used

### Requirement: Batch Progress Reporting

The batch runner SHALL expose an observable progress channel so the UI
can render `runsCompleted / totalRuns` without busy-polling.

#### Scenario: Progress increments per run

- **GIVEN** a batch of 100 runs in progress
- **WHEN** the 10th run completes
- **THEN** the progress signal SHALL emit
  `{runsCompleted: 10, totalRuns: 100}`

#### Scenario: Progress reaches total on completion

- **GIVEN** a batch of 100 runs has fully completed
- **WHEN** the progress signal is observed
- **THEN** the final emission SHALL be
  `{runsCompleted: 100, totalRuns: 100}`

### Requirement: Event Loop Yielding During Batch

The batch runner SHALL yield control to the event loop at least every
10 completed runs so that the main thread does not freeze during long
batches.

#### Scenario: Main thread stays responsive

- **GIVEN** a 500-run batch is executing
- **WHEN** the batch is halfway done
- **THEN** the runner SHALL have performed at least 25 `await
setTimeout(0)` yields (or equivalent)
- **AND** a UI progress bar bound to the progress channel SHALL update
  during the batch

### Requirement: Batch Cancellation

The batch runner SHALL accept an `AbortSignal` and produce a partial
`IBatchResult` when cancellation fires mid-batch.

#### Scenario: Cancellation returns partial aggregate

- **GIVEN** a 100-run batch in progress, 37 runs completed
- **WHEN** the caller aborts the signal
- **THEN** the runner SHALL stop after the current run finishes
- **AND** `aggregateBatchOutcomes` SHALL be called with the 37
  completed outcomes
- **AND** `IBatchResult.totalRuns` SHALL equal 37 (not 100)

#### Scenario: Immediate cancellation before first run

- **GIVEN** a batch is requested but the signal is already aborted
- **WHEN** `runBatch` is invoked
- **THEN** the runner SHALL return an empty `IBatchResult` with
  `totalRuns: 0`
- **AND** no `GameEngine` instances SHALL be created

### Requirement: Per-Run Error Isolation

A single run that throws SHALL NOT abort the entire batch; the error
SHALL be captured in the corresponding `IBatchOutcome` and the batch
SHALL continue.

#### Scenario: Engine error captured as outcome

- **GIVEN** a batch where run 3's `runToCompletion` throws `"Invalid
weapon state"`
- **WHEN** the batch completes
- **THEN** `outcomes[3]` SHALL contain `{runIndex: 3, seed, error:
"Invalid weapon state"}`
- **AND** `outcomes.length` SHALL equal the configured run count

#### Scenario: Batch aborts on systemic failure

- **GIVEN** a batch where more than 20% of runs error out
- **WHEN** the threshold is crossed
- **THEN** the batch SHALL abort
- **AND** the caller SHALL receive `"Quick Resolve failed: engine
errors"` with the partial outcomes attached

### Requirement: Invalid Run Count Rejection

The batch runner SHALL reject run counts outside the inclusive range
`[1, 5000]` before launching any sessions.

#### Scenario: Zero runs rejected

- **GIVEN** `options = { runs: 0 }`
- **WHEN** `runBatch` is invoked
- **THEN** the call SHALL throw `"Invalid run count"`
- **AND** no `GameEngine` SHALL be created

#### Scenario: Excessive runs rejected

- **GIVEN** `options = { runs: 10000 }`
- **WHEN** `runBatch` is invoked
- **THEN** the call SHALL throw `"Invalid run count"`

### Requirement: Auto-Generated Base Seed

When the caller omits `baseSeed`, the batch runner SHALL generate a
cryptographically random integer and include it in the returned
`IBatchResult` so the batch can be replayed deterministically.

#### Scenario: Omitted baseSeed is generated and reported

- **GIVEN** `options = { runs: 10 }` with no `baseSeed`
- **WHEN** `runBatch` completes
- **THEN** `IBatchResult.baseSeed` SHALL be a non-null integer
- **AND** calling `runBatch(config, { runs: 10, baseSeed:
result.baseSeed })` again SHALL reproduce the same
  `IBatchResult`

### Requirement: UI Progress Channel Contract

The simulation system SHALL expose the batch progress channel as a
React-query-compatible observable that the `useQuickResolve` hook can
subscribe to and surface to the `QuickSimResultPanel` progress bar
without busy-polling.

#### Scenario: Hook receives progress updates

- **GIVEN** `useQuickResolve()` is invoked with `runs: 100`
- **WHEN** a run completes
- **THEN** the hook's `{runsCompleted, totalRuns}` state SHALL update
  to reflect the new completion count
- **AND** any subscribed React component SHALL re-render within one
  animation frame

#### Scenario: Progress snapshot survives renders

- **GIVEN** a component subscribed to the progress channel mid-batch
- **WHEN** the component unmounts and remounts during the batch
- **THEN** the newly mounted component SHALL receive the current
  `{runsCompleted, totalRuns}` value on first render (no reset to
  zero)

### Requirement: UI Abort Signal Binding

The simulation system SHALL bind the `AbortSignal` exposed by
`useQuickResolve()` to the batch runner's cancellation contract so the
Cancel button stops the batch after the current run finishes. The hook SHALL
publish state only for its current batch while mounted. Cancellation SHALL
remain distinct from successful completion.

#### Scenario: Cancel from UI halts batch

- **GIVEN** a batch in progress dispatched via `useQuickResolve()`
- **WHEN** the consumer calls the hook's `cancel()` method
- **THEN** the underlying `AbortSignal` SHALL fire
- **AND** the batch runner SHALL stop after the current run finishes
- **AND** when the current batch returns its partial aggregate, the hook SHALL
  transition to `{isRunning: false, wasCancelled: true, result: null,
  partialResult: <partial>, error: null}`
- **AND** the completed-run count SHALL reflect the partial aggregate while
  the requested total remains unchanged
- **AND** progress emitted after cancellation SHALL be ignored

#### Scenario: Cancel before the completion continuation

- **GIVEN** the current batch has resolved but the hook has not published it
- **WHEN** the consumer cancels before the completion continuation runs
- **THEN** the hook SHALL expose the aggregate only as cancelled partial output
- **AND** `result` SHALL remain null

#### Scenario: Cancel is idempotent

- **GIVEN** a batch that has already been cancelled
- **WHEN** the consumer calls `cancel()` again
- **THEN** no error SHALL be thrown
- **AND** no additional state change SHALL occur

#### Scenario: Cancellation suppresses a late rejection

- **GIVEN** the current batch has been cancelled
- **WHEN** its service promise rejects
- **THEN** the hook SHALL settle with `isRunning: false`, `wasCancelled: true`,
  `result: null`, and `error: null`
- **AND** a systemic failure's attached aggregate SHALL appear only in
  `partialResult`

#### Scenario: Reset invalidates an in-flight batch

- **GIVEN** a batch is in flight
- **WHEN** the consumer calls `reset()`
- **THEN** the batch SHALL be aborted and the hook SHALL return to idle defaults
- **AND** `wasCancelled` SHALL be false
- **AND** late progress, results, or errors from that batch SHALL be ignored

#### Scenario: Replacement owns state and cancellation

- **GIVEN** a batch is in flight
- **WHEN** the consumer starts a replacement mutation
- **THEN** the old batch SHALL be aborted and cancellation state SHALL be cleared
- **AND** only the replacement SHALL publish progress, results, or errors
- **AND** old settlement SHALL NOT clear the replacement's abort controller
- **AND** the old batch SHALL remain unable to publish after replacement completes

#### Scenario: Unmount aborts the current batch

- **GIVEN** a batch is in flight
- **WHEN** the hook unmounts
- **THEN** its signal SHALL be aborted
- **AND** subsequent progress and settlement SHALL NOT publish state

#### Scenario: Ordinary completion and failure remain observable

- **GIVEN** a current mounted batch that has not been cancelled
- **WHEN** it completes successfully or fails
- **THEN** `wasCancelled` SHALL remain false
- **AND** success SHALL populate `result`
- **AND** failure SHALL populate `error` and any systemic-failure `partialResult`

### Requirement: Pilot Skills Drive AI Decisions

AI inputs SHALL use each unit's real `gunnery` and `piloting`. `createInitialState()` and `createMinimalUnitState()` SHALL carry them from `IGameUnit` (populated from `IPilot.skills` by `encounterToGameSession.buildGameUnitsForForce`) into `IUnitGameState`, and `toAIUnitState()` SHALL read them there. `DEFAULT_GUNNERY` and `DEFAULT_PILOTING` SHALL be used only as `toAIUnitState`'s fallback when the field is absent; `AttackAI`, `MoveAI` and `RetreatAI` SHALL read skills only through `IAIUnitState`.

#### Scenario: AI threat scoring uses real gunnery

- **GIVEN** identical setups with attacker `gunnery: 2` and `gunnery: 5`
- **WHEN** `AttackAI.scoreThreat` scores the same target
- **THEN** gunnery 2 SHALL score higher (gunnery is a divisor), by more than any tie-break noise

#### Scenario: Pilot skill propagates from encounter to AI

- **GIVEN** `assignments[0].pilotId` resolving to a pilot with `skills.gunnery = 3`
- **WHEN** the unit passes through `buildGameUnitsForForce`, `createInitialState` and `toAIUnitState`
- **THEN** `IAIUnitState.gunnery` SHALL be 3 and `AttackAI` SHALL use 3

#### Scenario: Default fallback for synthetic units

- **GIVEN** a `createMinimalUnitState()` unit without pilot data
- **THEN** `gunnery` SHALL be `DEFAULT_GUNNERY` (4) and `piloting` `DEFAULT_PILOTING` (5)

#### Scenario: Skill delta produces measurable battle outcome

- **GIVEN** a 100-run seeded batch, side A gunnery 2 vs side B gunnery 5, identical mechs
- **THEN** A's win rate SHALL exceed B's by at least 10 percentage points
- **AND** A's average turns to victory SHALL be below the symmetric-skill baseline

#### Scenario: PR smoke keeps pilot-skill batch proof bounded

- **GIVEN** the pilot-skill variance test's default 100-run asymmetric batch and 100-run symmetric baseline
- **WHEN** PR CI runs the perf-sensitive simulation smoke lane
- **THEN** explicit CI configuration MAY lower the run count, keeping the same seeded asymmetric-vs-symmetric assertions
- **AND** local/default runs SHALL stay at 100

### Requirement: Pluggable AI Player

The simulator SHALL take its AI through the `IAIPlayer` interface; `BotPlayer` SHALL implement it with no behavior change. `SimulationRunner` SHALL accept an optional `aiPlayerFactory`, defaulting to `BotPlayer` with `DEFAULT_BEHAVIOR` and called once per run with the per-run `SeededRandom` and an `IBotBehavior`. For per-side variants (for example `--ai-side-a aggressive --ai-side-b defensive`) it SHALL accept `aiPlayerFactoryBySide: { A: AIPlayerFactory; B: AIPlayerFactory }`, giving each side its own instance.

#### Scenario: Default factory produces BotPlayer

- **GIVEN** no `aiPlayerFactory`
- **THEN** each side SHALL be driven by `BotPlayer` with `DEFAULT_BEHAVIOR`, and existing simulation suites SHALL pass unchanged

#### Scenario: Custom factory injects alternative AI

- **GIVEN** a factory returning `StandStillAIPlayer` (null from movement and physical phases)
- **WHEN** 5 turns run
- **THEN** no unit SHALL move and `StandStillAIPlayer.playMovementPhase` SHALL be the method invoked

#### Scenario: Side-keyed factory yields different AI per side

- **GIVEN** `{ A: aggressive-factory, B: defensive-factory }`
- **THEN** each side SHALL use its own `IBotBehavior`
- **AND** over 200 runs the aggressive-vs-defensive win rate SHALL be between 10% and 90% inclusive

#### Scenario: Behavior variant registry exposes named presets

- **THEN** `getBehaviorVariant('aggressive')` SHALL have `retreatThreshold > 0.5` and `safeHeatThreshold > 13`
- **AND** `'defensive'` SHALL have `retreatThreshold < 0.5` and `safeHeatThreshold < 13`
- **AND** `'unknown'` SHALL throw an error naming the requested variant

### Requirement: Simulation Result Carries Participant Identity

`ISimulationRunResult` SHALL carry a `schemaVersion` field. When the result was produced by a swarm-harness run, `schemaVersion` SHALL equal `2` and the result SHALL include a `participants` payload identifying every unit that fought in the run by side, unit ID, chassis ID, pilot ID, gunnery, piloting, and AI variant name.

Existing consumers that ignore `schemaVersion` SHALL continue to work because the existing fields are preserved. Consumers that need participant identity SHALL gate on `schemaVersion >= 2` before reading `participants`.

#### Scenario: Schema version preserved on existing path

- **GIVEN** a `SimulationRunner.run` called from the existing (non-swarm) `BatchRunner` invocation in the integration test
- **WHEN** the run completes
- **THEN** the result's `schemaVersion` SHALL equal `1`
- **AND** the result SHALL NOT carry a `participants` payload
- **AND** existing assertions on side-aggregate fields SHALL continue to pass

#### Scenario: Swarm run emits participants

- **GIVEN** a swarm-harness invocation that constructs a force from the random force generator
- **WHEN** the run completes
- **THEN** `result.schemaVersion` SHALL equal `2`
- **AND** `result.participants` SHALL be an array with one entry per participating unit
- **AND** each entry SHALL include `sideId`, `unitId`, `chassisId`, `pilotId`, `gunnery`, `piloting`, and `aiVariant`
- **AND** the array length SHALL equal the total unit count across both sides

#### Scenario: chassisId resolves to a valid catalog entry

- **GIVEN** a `participants` payload from a swarm run
- **WHEN** any `chassisId` is looked up in `public/data/units/battlemechs/index.json`
- **THEN** the index SHALL contain a matching entry
- **AND** the matching entry SHALL have a non-null `bv` field

#### Scenario: pilotId is unique within a single run

- **GIVEN** a `participants` payload from a swarm run with synthesized pilots
- **WHEN** all `pilotId` values are collected into a Set
- **THEN** the Set size SHALL equal the array length (no duplicate pilot IDs within the run)

### Requirement: MAX_TURNS Engine Ceiling Set to 100

The engine SHALL use the smaller of a positive requested limit and 100 turns. A nonpositive limit means 100 turns.

#### Scenario: Config requesting 200-turn limit clamps to 100

- **GIVEN** `turnLimit: 200`
- **THEN** the run MUST end at or before turn 100

#### Scenario: Zero turn limit defaults to MAX_TURNS

- **GIVEN** `turnLimit: 0` (no explicit limit)
- **THEN** the run MUST end at or before turn 100

#### Scenario: Real catalog 2v2 fights run to natural conclusion

- **GIVEN** a swarm 2v2 with default AI variants and a 50-turn config limit
- **THEN** the run MUST be able to finish within 100 turns and MUST NOT be clamped to the old 10-turn ceiling, which left every real-catalog encounter Incomplete

### Requirement: Engine Determinism Contract With Acknowledged Residual Gap

Two runs with the same seed, `ISimulationConfig` and injected `D6Roller` SHALL produce byte-identical event logs for at least the first 10 turns. After turn 10 they MAY diverge by up to 1 event per 300; a future change MUST close this gap. The skipped test at `src/simulation/__tests__/integration.test.ts:272` ("should produce identical results for same seed") is its canary: it MUST stay skipped until the gap closes, and the closing change MUST re-enable it.

#### Scenario: 10-turn seeded run produces identical logs

- **GIVEN** two runners seeded `42` with identical `STANDARD_LANCE` configs (`turnLimit: 10`) and identical `SeededD6Roller`s
- **THEN** `result1.events.length === result2.events.length` and `JSON.stringify(result1.events) === JSON.stringify(result2.events)`

#### Scenario: 20-turn STANDARD_LANCE may diverge by ≤1 event per 300

- **GIVEN** two seeded `STANDARD_LANCE` runs with `turnLimit: 20`
- **THEN** `Math.abs(result1.events.length - result2.events.length)` MUST be ≤ `Math.ceil(events.length / 300)`
- **AND** the strict-equality test MUST stay skipped until a follow-on change closes the gap

### Requirement: Deterministic D6 Roller Adapter for Test Pyramid

The simulation engine SHALL provide a `SeededD6Roller` class at `src/simulation/core/SeededD6Roller.ts` that adapts the existing `SeededRandom` (Mulberry32) PRNG to the `D6Roller` interface defined at `src/utils/gameplay/diceTypes.ts`. The roller MUST implement `rollD6()` returning an integer 1-6 and `roll2d6()` returning the sum of two independent rolls in 2-12.

#### Scenario: Two rollers seeded with the same value produce identical sequences

- **GIVEN** two `SeededD6Roller` instances each constructed with seed `42`
- **WHEN** each calls `roll2d6()` 1000 times
- **THEN** the resulting sequences MUST be byte-identical

#### Scenario: Roller distribution matches analytic 2d6 CDF

- **GIVEN** a `SeededD6Roller` constructed with seed `42`
- **WHEN** 100000 `roll2d6()` calls are made
- **THEN** the histogram of (1+1) through (6+6) outcomes MUST be within ±5% of the analytic 1/36-per-(d1,d2)-pair distribution

#### Scenario: Roller can be passed to combat utility helpers

- **GIVEN** any utility function in `src/utils/gameplay/damage/` or `src/utils/gameplay/criticalHitResolution/` that consumes 2d6
- **WHEN** the function accepts an optional `roller?: D6Roller` parameter
- **THEN** the function MUST use the injected roller when provided AND fall back to `defaultD6Roller` when omitted

### Requirement: Catalog-Hydrated Unit State

Every swarm participant's `IUnitGameState` SHALL be hydrated from its catalog `IFullUnit`: `toAIUnitState()` (`src/simulation/runner/SimulationRunnerSupport.ts`) MUST look up the real `unitId` through the catalog service and map its weapons, armor and structure. The legacy single-medium-laser fallback MAY remain for non-swarm callers but MUST NOT be the swarm default.

#### Scenario: Atlas AS7-D hydrates with its real loadout

- **GIVEN** participant `unitId: 'atlas-as7-d'`
- **THEN** weapons MUST include 1× AC/20, 1× LRM-20, 4× Medium Laser and 1× SRM-6
- **AND** armor MUST total 304 across 11 locations (HD/CT/CTR/LT/LTR/RT/RTR/LA/RA/LL/RL)

#### Scenario: Locust LCT-1V hydrates with its real loadout

- **THEN** weapons MUST be 1× Medium Laser and 2× Machine Gun, with total armor 64

### Requirement: Combat Event Causal Ordering

A resolved weapon attack SHALL emit, in order: `AttackDeclared` → `AttackResolved` → `DamageApplied` (per location) → `LocationDestroyed` (when armor and structure both reach zero) → `TransferDamage` (per transfer) → `CriticalHit` (per crit triggered) → `CriticalHitResolved` (per slot) → `ComponentDestroyed` (per destroyed component) → `UnitDestroyed` (if applicable). Replay, MetricsCollector, swarm aggregation, P2P sync and anomaly detectors MUST be able to rely on this order.

#### Scenario: Atlas hits Locust and destroys CT, ordering verified

- **GIVEN** a seeded Atlas-vs-Locust where the AC/20 hits and destroys the Locust's CT
- **THEN** the log MUST read `AttackDeclared { weaponId: 'ac20' }`, `AttackResolved { hit: true, hitLocation: 'CT' }`, `DamageApplied`, `LocationDestroyed { location: 'CT' }`, `UnitDestroyed { cause: 'ct_destroyed' }`

#### Scenario: Crit chain emits in causal order

- **GIVEN** a structure hit whose critical destroys the gyro
- **THEN** `CriticalHit { count: 1 }` MUST precede `CriticalHitResolved { component: 'gyro' }`, which MUST precede `ComponentDestroyed { component: 'gyro' }`

### Requirement: Audit of Unseeded Dice in Combat Pipeline

The CI pipeline SHALL include a grep-based guard that fails when `Math.random()` appears in `src/utils/gameplay/` or `src/simulation/` outside the `defaultD6Roller` definition site. Production code MAY accept the default roller but MUST NOT bypass it.

#### Scenario: CI fails on new Math.random() in damage utility

- **GIVEN** a hypothetical PR introducing `Math.random()` in `src/utils/gameplay/damage/critical.ts` outside the `defaultD6Roller` definition
- **WHEN** the determinism-audit CI step runs
- **THEN** the step MUST fail with a message identifying the offending file and line

### Requirement: SimulationRunner Phase Loop Emits Typed Events

`SimulationRunner.run()` SHALL emit typed events for every state transition consumers depend on: each combat phase (movement, weapon attack, physical attack, post-combat heat / PSR / end of turn) MUST emit at least one event per resolved action, heat MUST be applied through `HeatGenerated` / `HeatDissipated` / `HeatEffectApplied` rather than silent mutation, and `GameStarted` / `GameEnded` MUST bracket each run.

#### Scenario: 1-turn 1v1 fight emits the expected event types

- **GIVEN** a seeded 1-turn 1v1 with both units in range
- **THEN** the log MUST contain at least `GameStarted`, `MovementDeclared` × 2, `AttackDeclared`, `AttackResolved`, `DamageApplied`, `HeatGenerated`, `HeatDissipated`, `TurnEnded`, `GameEnded`

#### Scenario: Heat phase events fire even when heat is zero

- **GIVEN** a unit that neither moves nor fires
- **THEN** `HeatGenerated { amount: 0 }` and `HeatDissipated` MUST still fire

### Requirement: Event Log Chronological Contract

The `IGameEvent.sequence` field (defined on `IGameEventBase` in `src/types/gameplay/GameSessionInterfaces.ts`) is the canonical chronological key for events emitted by `SimulationRunner`. Within a single `gameId`, sequence numbers SHALL be monotonically increasing across consecutive events in `result.events`. Consumers — including the always-on event-log persistence module at `src/simulation/runner/eventLogPersistence.ts` — MAY rely on this ordering without re-sorting.

The existing `IGameEvent` discriminated-union shape (`IGameEventBase` + per-type `payload`) is the contract for persisted event logs. The persistence module SHALL serialize events with `JSON.stringify(event)` and SHALL NOT add wrapper objects, schema-version fields, or transformation layers above the runtime event shape.

The `gameId` field on every `IGameEvent` MUST be stable for the duration of a single `runner.run(simConfig)` invocation. All events emitted by one run share one `gameId`.

#### Scenario: Sequence numbers strictly increase across a run

- **GIVEN** a single completed `runner.run(simConfig)` invocation that returns `result.events`
- **WHEN** the events are iterated in array order
- **THEN** `events[i+1].sequence` SHALL be strictly greater than `events[i].sequence` for every adjacent pair
- **AND** every event's `gameId` SHALL equal `result.gameId`

#### Scenario: Persisted NDJSON preserves the runtime shape exactly

- **GIVEN** an event emitted by the runner with shape `{ id, gameId, sequence, timestamp, type, turn, phase, payload, ... }`
- **WHEN** the event is serialized via `JSON.stringify(event)`, written as one NDJSON line, then re-parsed via `JSON.parse(line)`
- **THEN** the parsed object SHALL deep-equal the original event
- **AND** no consumer-visible fields SHALL be added, removed, or renamed by the persistence layer

### Requirement: Runner Emits GameCreated as Seed Event

`SimulationRunner.run(config)` SHALL emit exactly one `GameCreated` as `events[0]` (`sequence: 0`), before any turn-phase event. It seeds every consumer of the persisted NDJSON log (replay reducer, fog-aware filtering, scenario-test bootstrap). Its `IGameCreatedPayload`:

- `payload.units` MUST hold one `IGameUnit` per allocated slot, with `id` equal to the `createInitialState` slot id (`player-N` / `opponent-N`) and `side` equal to that slot's `IUnitGameState.side`.
- `payload.config.mapRadius` and `payload.config.turnLimit` MUST equal the input config's.
- `payload.config.victoryConditions` and `payload.config.optionalRules` MAY default to `['destruction']` and `[]`, since the runner is single-mode.

With a `UnitHydrationMap`, each entry's `name`, `unitRef`, `pilotRef`, `gunnery` and `piloting` SHALL come from hydration. Without one, `name` MAY be the slot id, `unitRef` and `pilotRef` MAY be placeholders, and skills SHALL use the runner defaults.

#### Scenario: First event in a swarm run is GameCreated

- **GIVEN** no hydration map and `seed: 42`, `mapRadius: 9`, `turnLimit: 0`, `unitCount: { player: 2, opponent: 2 }`
- **THEN** `events[0].type` SHALL be `GameEventType.GameCreated` with `sequence` 0 and exactly 4 units
- **AND** every later event SHALL have `sequence > 0`

#### Scenario: GameCreated payload reflects roster from initial state

- **GIVEN** `unitCount: { player: 1, opponent: 3 }` and no hydration
- **THEN** units SHALL be `player-1` (`GameSide.Player`) and `opponent-1..3` (`GameSide.Opponent`)
- **AND** `config.mapRadius` SHALL equal the input

#### Scenario: GameCreated payload reads hydrated unit names when hydration is present

- **GIVEN** hydration for `player-1` with `fullUnit.chassis === 'Atlas'` and `fullUnit.model === 'AS7-D'`, and `unitCount: { player: 1, opponent: 1 }`
- **THEN** `player-1` SHALL have `name === 'Atlas AS7-D'` (or some canonical concatenation) and the hydrated `gunnery` and `piloting` when present

### Requirement: Shared Terrain Movement-Cost Utility

`getTerrainMovementCost` and `getPrimaryTerrainFeature` SHALL live in `src/utils/gameplay/terrainMovementCost.ts`. `src/simulation/` SHALL get terrain cost only from there and SHALL NOT import from `src/components/`; the rendering module SHALL re-export both so its call sites are unchanged.

#### Scenario: Open ground costs one movement point

- **GIVEN** a hex with no terrain features
- **THEN** `getTerrainMovementCost` SHALL return `1`

#### Scenario: Heavy terrain costs more than open ground

- **GIVEN** a heavy-woods hex
- **THEN** it SHALL return more than `1`

#### Scenario: Simulation layer does not import rendering code

- **THEN** no AI pathfinder or move-scorer import SHALL resolve into `src/components/`, and terrain cost SHALL come from `src/utils/gameplay/terrainMovementCost.ts`

### Requirement: AI Difficulty Tier Registry

The registry SHALL map `Green`, `Regular`, `Veteran` and `Elite` to frozen `IAITierParameters`. `getTierParameters(name)` SHALL return the record for a known tier and throw for an unknown one. `IBotBehavior.tier` is optional, player-selectable per scenario, and defaults to `Regular`. Later AI changes SHALL add their own blocks without modifying existing ones.

The movement block carries `pathfinderEnabled`, `coverWeight`, `losDenialWeight` and `terrainCostWeight`. `Green` and `Regular` SHALL set `pathfinderEnabled: false` with zero weights, reproducing the legacy move scorer exactly; `Veteran` and `Elite` SHALL set it `true`.

#### Scenario: Every tier resolves to a parameter record

- **THEN** each of the four tiers SHALL return a record with a populated movement block

#### Scenario: Unknown tier name throws

- **THEN** an unknown name SHALL throw an error naming it and listing the valid tiers

#### Scenario: Default tier is Regular

- **GIVEN** an `IBotBehavior` with no `tier`
- **THEN** `Regular` SHALL be used

#### Scenario: Lower tiers reproduce the legacy scorer

- **GIVEN** a `Green` or `Regular` bot
- **THEN** its move score SHALL equal the legacy `scoreMove` output for the same inputs

### Requirement: AI Terrain-Cost Pathfinder

`AITerrainPathfinder` SHALL expose `findPath(request)` and `findAllPaths(grid, origin, movementType, capability)` per the frozen API. `findPath` returns an `IAIPath` with destination, ordered hexes from origin, total MP cost (sum of per-hex `getTerrainMovementCost`) and `reachable`. The search SHALL be deterministic, breaking equal-cost ties by canonical hex-neighbor order without consuming `SeededRandom`. A destination beyond the MP budget SHALL return `reachable: false` with a best-effort partial path. `findAllPaths` SHALL return the cheapest path to every reachable destination keyed by `"q,r"`.

#### Scenario: Pathfinder routes around costly terrain

- **GIVEN** a straight route through heavy woods and an equal-length open-ground route
- **THEN** `findPath` SHALL return the open route with the lower `totalMpCost`

#### Scenario: Pathfinding is deterministic

- **THEN** identical requests SHALL return identical hex sequences and `totalMpCost`

#### Scenario: Unreachable destination is flagged

- **GIVEN** a destination whose cheapest path exceeds the MP budget
- **THEN** `reachable` SHALL be `false`

#### Scenario: findAllPaths agrees with per-destination findPath

- **THEN** the path `findAllPaths` gives for a destination SHALL equal `findPath`'s for it

### Requirement: Terrain-Aware Move Scoring

When `pathfinderEnabled` is true, `MoveAI` SHALL add three weighted terms: `coverWeight` when the destination gives partial cover or better; `losDenialWeight` when it breaks the highest-threat enemy's line of sight; and minus `terrainCostWeight` scaled by (path MP cost − straight-line hex distance). Existing LoS, arc, closing-distance and heat terms SHALL be unchanged. When false, none of the three SHALL apply.

#### Scenario: Veteran bot seeks cover

- **GIVEN** a `Veteran` bot choosing between partial cover and open ground, otherwise equal
- **THEN** the cover hex SHALL score higher and be chosen

#### Scenario: Veteran bot breaks enemy line of sight

- **GIVEN** two equal-cost destinations, one visible to the top-threat enemy and one breaking its LoS
- **THEN** the LoS-breaking one SHALL score higher

#### Scenario: Wasteful path scores below an efficient path

- **GIVEN** equal tactical value, one path costing more than its hex distance and one costing exactly its distance
- **THEN** the efficient destination SHALL score higher for a `Veteran` bot

#### Scenario: Regular bot ignores the new terms

- **GIVEN** a `Regular` bot
- **THEN** the three terms SHALL contribute zero and its choice SHALL match the legacy scorer

### Requirement: Resource-Planning Tier Parameters

Each tier SHALL carry a resource block: `heatLookaheadTurns`, `ammoConservationWeight`, `critSeekingWeight`, `weaponModeSelection`. `Green` and `Regular` SHALL set lookahead `0`, zero weights and `weaponModeSelection: false`, making resource planning inert; `Veteran` and `Elite` SHALL set active values. The block SHALL be additive and SHALL NOT modify the movement block.

#### Scenario: Every tier resolves a resource block

- **THEN** each tier SHALL return a populated `IAITierResourceParameters`

#### Scenario: Lower tiers disable resource planning

- **GIVEN** a `Green` or `Regular` bot
- **THEN** heat projection SHALL be skipped, ammo conservation SHALL not affect selection, crit-seeking SHALL add zero, and multi-mode weapons SHALL fire their default mode

### Requirement: Multi-Turn Heat Projection

When `heatLookaheadTurns > 0`, `AIHeatPlanner.projectHeat` SHALL project heat over the window from current heat, dissipation and the candidate fire list's per-turn heat, and report the first turn with predicted shutdown risk. If shutdown is predicted in the window, `AttackAI` SHALL lower the effective heat budget to flatten the curve. The single-turn heat trim SHALL still run each turn. Projection SHALL be pure and deterministic, with no `SeededRandom`.

#### Scenario: Rising heat curve flags the shutdown turn

- **GIVEN** per-turn heat above dissipation
- **THEN** `shutdownRiskTurn` SHALL be the first turn projected heat crosses the shutdown ceiling

#### Scenario: Sustainable fire list reports no risk

- **GIVEN** per-turn heat no higher than dissipation
- **THEN** `shutdownRiskTurn` SHALL be `-1`

#### Scenario: Veteran bot throttles before shutdown

- **GIVEN** a `Veteran` bot whose alpha strike would shut it down two turns out
- **THEN** the budget SHALL be lowered, lower-efficiency weapons culled, and the unit SHALL NOT shut down within the window

### Requirement: Ammo-Runway Projection

When `ammoConservationWeight > 0`, `AIAmmoRunway` SHALL estimate per ammo weapon the turns of fire left and a conservation multiplier in `[0, 1]`: a short runway lowers selection priority, a long one is neutral, and energy weapons report infinite runway and neutral weight. The zero-ammo cull SHALL be unchanged; runway SHALL modulate priority only, never eligibility.

#### Scenario: Scarce ammo lowers selection priority

- **GIVEN** an ammo weapon with only a few turns of fire left on a `Veteran` bot
- **THEN** its priority SHALL drop but it SHALL remain eligible

#### Scenario: Abundant ammo is neutral

- **GIVEN** a long runway
- **THEN** its priority SHALL be unchanged

#### Scenario: Energy weapons are unaffected

- **THEN** an energy weapon SHALL report infinite runway and neutral weight

### Requirement: Crit-Seeking Target Weighting

When `critSeekingWeight > 0`, `AttackAI.scoreTarget` SHALL add a term, times `critSeekingWeight`, proportional to structural exposure (stripped armor, prior internal damage, or an open location where a crippling critical is reachable). A fully armored target SHALL get zero. Threat and kill-probability terms SHALL be unchanged; the term is additive.

#### Scenario: Exposed target scores higher

- **GIVEN** two targets equal in threat and kill probability, one with an open side torso and one fully armored, on a `Veteran` bot
- **THEN** the open-torso target SHALL score higher

#### Scenario: Threat still dominates crit-seeking

- **GIVEN** a near-dead light with an open location and a fresh heavy with far larger threat
- **THEN** threat and kill probability MAY still rank the heavy higher

#### Scenario: Crit-seeking disabled yields the legacy score

- **GIVEN** `critSeekingWeight` zero
- **THEN** the score SHALL equal the legacy `scoreTarget` output

### Requirement: Multi-Mode Weapon Selection

When `weaponModeSelection` is on, `AIWeaponModeSelector` SHALL choose each multi-mode weapon's mode for maximum expected damage given range, target armor state and remaining heat budget, recording it on the declared attack. A weapon without firing-mode metadata SHALL fire its default mode unchanged.

#### Scenario: LB-X picks cluster against an exposed target

- **GIVEN** an LB-X and a target with stripped armor or active evasion
- **THEN** cluster mode SHALL be chosen

#### Scenario: LB-X picks slug against a fresh target

- **GIVEN** an LB-X and a fresh, fully armored target at short range
- **THEN** slug mode SHALL be chosen

#### Scenario: Rate-of-fire weapon drops to single fire under heat pressure

- **GIVEN** an Ultra autocannon and a heat budget that cannot absorb double fire
- **THEN** single fire SHALL be chosen

#### Scenario: Single-mode weapon passes through unchanged

- **GIVEN** no firing-mode metadata
- **THEN** the default mode SHALL fire and the attack SHALL match legacy behavior

### Requirement: Coordination Tier Parameters

Each tier SHALL carry a coordination block: `lanceCoordination`, `cohesionRadius`, `cohesionWeight`, `focusFireWeight`. `Green`, `Regular` and `Veteran` SHALL set `lanceCoordination: false` with zero weights, so `Veteran` stays exactly movement plus resource planning; `Elite` SHALL set active values. The block SHALL be additive and SHALL NOT modify the movement or resource blocks.

#### Scenario: Every tier resolves a coordination block

- **THEN** each tier SHALL return a populated `IAITierCoordinationParameters`

#### Scenario: Veteran tier excludes coordination

- **GIVEN** a `Veteran` bot
- **THEN** the lance planner SHALL NOT be consulted and targeting and movement SHALL match per-unit movement and resource behavior

### Requirement: Multi-Unit Threat Aggregation

With `lanceCoordination` on, `AIThreatMap.buildThreatMap` SHALL rank enemies by threat summed across the lance as `IThreatEntry` records: enemy id, summed threat, and the friendly units that can engage it this turn. It SHALL be pure, deterministic and independent of input order.

#### Scenario: Higher aggregate threat ranks first

- **THEN** an enemy with larger summed threat SHALL rank above one with smaller

#### Scenario: Aggregation is order-independent

- **THEN** the same unit sets in different orders SHALL give identical maps

#### Scenario: Engageable list excludes out-of-range units

- **GIVEN** an enemy one friendly can reach this turn and another cannot
- **THEN** `engageableBy` SHALL list only the one that can

### Requirement: Focus-Fire Coordination

With `lanceCoordination` on, `AIFireCoordinator` SHALL produce an `IFireAssignment` of friendly units to targets, preferring assignments whose combined expected damage finishes a target this turn. Surplus firepower beyond what finishes a target SHALL go to the next-ranked threat. When nothing is finishable, the lance SHALL focus the highest-aggregate-threat target the most units can engage. `playAttackPhase` SHALL bias each unit toward its assignment, falling back to its own threat-scored pick when the assignment is out of arc or range.

#### Scenario: Lance concentrates fire to finish a target

- **GIVEN** a target two units can destroy together but not alone, on an `Elite` lance
- **THEN** both SHALL be assigned to it and it SHALL be in `finishableTargets`

#### Scenario: Surplus firepower is released

- **GIVEN** a target already finishable by two units and a third that could also engage it
- **THEN** the third SHALL be assigned to the next-ranked threat

#### Scenario: Unreachable assignment falls back to the unit's own pick

- **GIVEN** an assigned target out of the unit's arc and range
- **THEN** `playAttackPhase` SHALL use the unit's own pick without error

### Requirement: Formation Cohesion Movement

With `lanceCoordination` on, `MoveAI` SHALL add a cohesion term, times `cohesionWeight`, penalizing destinations beyond `cohesionRadius` of the lance centroid, plus an extra penalty for entering enemy line of sight with no lancemate within `cohesionRadius`. Destinations inside the radius pay nothing. The term is additive over terrain-aware scoring and is zero when coordination is off.

#### Scenario: Drifting unit is pulled back toward the lance

- **GIVEN** an `Elite` bot choosing between in-radius and out-of-radius destinations, otherwise equal
- **THEN** the in-radius one SHALL score higher

#### Scenario: Advancing alone into enemy line of sight is penalized

- **GIVEN** a destination in enemy LoS with no lancemate within `cohesionRadius`
- **THEN** it SHALL take the extra lone-advance penalty

#### Scenario: In-formation unit is unaffected

- **GIVEN** a destination inside `cohesionRadius`
- **THEN** the cohesion term SHALL be zero

### Requirement: Per-Lance Turn Plan

With `lanceCoordination` on, `AILancePlanner.planTurn` SHALL run once per side per turn and return an immutable `ILanceTurnPlan` (threat map, fire assignment, centroid) that every unit's move and attack decisions consume. `BotPlayer` SHALL take an optional lance context; without it, decisions SHALL be the legacy per-unit ones. The plan SHALL be a pure deterministic function of the unit set, with no `SeededRandom`.

#### Scenario: One plan drives every unit in the lance

- **GIVEN** a four-unit `Elite` lance
- **THEN** one plan SHALL be produced and all four units SHALL read from it

#### Scenario: Omitting the lance context preserves per-unit behavior

- **THEN** without the lance context, decisions SHALL equal the legacy per-unit behavior

#### Scenario: The plan is deterministic

- **THEN** calling `planTurn` twice on the same unit sets SHALL give identical threat maps, assignments and centroids

### Requirement: Objective-Awareness Tier Parameters

Each tier SHALL carry an objective block: `objectiveAwareness`, `objectiveSeekingWeight`, `objectiveHoldWeight`. `Green`, `Regular` and `Veteran` SHALL set `objectiveAwareness: false` with zero weights, playing every scenario as `Destroy`; `Elite` SHALL set active values. The block SHALL be additive and SHALL NOT modify the movement, resource or coordination blocks.

#### Scenario: Every tier resolves an objective block

- **THEN** each tier SHALL return a populated `IAITierObjectiveParameters`

#### Scenario: Lower tiers ignore the objective map

- **GIVEN** a `Green`, `Regular` or `Veteran` bot in a `Capture` scenario
- **THEN** the objective planner SHALL NOT be consulted and the bot SHALL play pure attrition

### Requirement: Objective Ingestion and Classification

With `objectiveAwareness` on, `AIObjectivePlanner.classifyObjectives` SHALL read the session `objectives` map and scenario objective type and classify each marker for the bot's side as `take` (must control to win), `hold` (must keep controlling to win) or `deny` (must keep the enemy off). An empty map or a `Destroy` scenario SHALL yield nothing. Classification SHALL be pure and deterministic and SHALL NOT modify markers.

#### Scenario: Attacker capture marker classifies as take

- **GIVEN** a `Capture` scenario with the bot attacking
- **THEN** each marker SHALL be `take`

#### Scenario: Defender objective marker classifies as hold

- **GIVEN** a `Defend` scenario with the bot defending
- **THEN** each marker SHALL be `hold`

#### Scenario: Destroy scenario yields no objectives

- **GIVEN** a `Destroy` scenario, with or without stray markers
- **THEN** the result SHALL be empty and the bot SHALL fall back to coordinated combat

### Requirement: Objective-Aware Lance Planning

With `objectiveAwareness` on and a non-`Destroy` scenario, the lance plan SHALL give each unit a role: `capture` to the unit(s) nearest a `take` marker by pathfinder cost, `hold` to the unit(s) on or nearest a `hold` marker, `screen` to the rest. Capture and hold units carry their target hex. Assignment SHALL be a pure deterministic function of the objective map and unit positions.

#### Scenario: Capture role goes to the nearest unit

- **GIVEN** a `take` marker and two units at different pathfinder distances
- **THEN** the closer unit SHALL get `capture`

#### Scenario: Hold role goes to the unit on the marker

- **GIVEN** a `hold` marker occupied by one friendly unit
- **THEN** that unit SHALL get `hold` with the marker hex as target

#### Scenario: Remaining units screen

- **GIVEN** one capture unit and one hold unit assigned
- **THEN** every other unit SHALL get `screen` with no objective hex

### Requirement: Objective-Seeking Movement

With `objectiveAwareness` on, `MoveAI` SHALL add an objective term. Capture units: `objectiveSeekingWeight` scaled by the reduction in pathfinder distance to their `take` marker, with a large bonus for the marker hex. Hold units: `objectiveHoldWeight` on their marker, a reduced value on adjacent hexes, zero for leaving it. Screen units: zero. The term is additive over terrain-aware and cohesion terms and zero when awareness is off.

#### Scenario: Capture unit moves onto its objective

- **GIVEN** an `Elite` capture unit with destinations on and off its `take` marker
- **THEN** the on-marker one SHALL score higher and the unit SHALL move toward the marker

#### Scenario: Hold unit stays on its objective

- **GIVEN** an `Elite` hold unit choosing between staying on its marker and leaving to chase
- **THEN** staying SHALL score higher

#### Scenario: Screen unit ignores the objective term

- **THEN** an `Elite` screen unit's objective term SHALL be zero

### Requirement: Objective-Aware Target Discipline

With `objectiveAwareness` on, capture and hold units SHALL favor targets they can engage without leaving their objective hex or the path to it, firing from the objective rather than chasing off it. Screen units SHALL target exactly as in coordinated combat. This is a bias over the lance fire assignment, not a replacement: objective units still focus fire with the lance on an in-discipline target.

#### Scenario: Hold unit engages from its objective

- **GIVEN** an `Elite` hold unit on its marker and an enemy it could reach only by leaving
- **THEN** it SHALL NOT leave the marker and SHALL engage the best target reachable from it

#### Scenario: Screen unit selects targets normally

- **THEN** an `Elite` screen unit SHALL target as in coordinated combat with no objective bias

### Requirement: Advanced-Systems Tier Parameters

Each tier SHALL carry an advanced block: `advancedSystems`, `jumpTacticsWeight`, `ecmAvoidanceWeight`, `ecmCoverageWeight`, `visionWeight`. `Green`, `Regular` and `Veteran` SHALL set `advancedSystems: false` with zero weights, keeping jump, ECM and vision awareness inert and the flat-probability jump roll; `Elite` SHALL set active values. The block SHALL be additive and SHALL NOT modify the movement, resource, coordination or objective blocks.

#### Scenario: Every tier resolves an advanced block

- **THEN** each tier SHALL return a populated `IAITierAdvancedParameters`

#### Scenario: Lower tiers ignore advanced systems

- **GIVEN** a `Green`, `Regular` or `Veteran` bot
- **THEN** jump selection SHALL use the flat-probability roll and ECM and vision terms SHALL be zero

### Requirement: AI Jump-Jet Tactics

With `advancedSystems` on, `AIJumpTactics.evaluateJump` SHALL score the best jump destination for terrain clearing, elevation gain and charge or melee escape, and report whether jumping risks shutdown within the heat lookahead window (jump heat goes through multi-turn heat projection). `BotPlayer.selectMovementType` SHALL choose Jump only when that score clears a threshold. With it off, jump selection SHALL keep the flat-probability roll.

#### Scenario: Bot jumps to clear costly terrain

- **GIVEN** an `Elite` unit whose destination is walkable only through costly heavy terrain
- **THEN** the jump SHALL get a high terrain-clearing score and Jump SHALL be chosen

#### Scenario: Heat-unsafe jump is rejected

- **GIVEN** jump heat that would cause shutdown inside the lookahead window
- **THEN** `heatUnsafe` SHALL be `true` and the jump SHALL NOT be chosen on heat grounds alone

#### Scenario: Bot jumps to escape a charge

- **GIVEN** an adjacent enemy threatening a physical attack and a heat-safe jump that breaks adjacency
- **THEN** the jump SHALL get a charge-escape bonus and Jump SHALL be chosen

#### Scenario: Lower tier keeps the flat jump roll

- **GIVEN** a `Veteran` unit
- **THEN** jump selection SHALL use the legacy flat-probability roll

### Requirement: AI Electronic-Warfare Awareness

With `advancedSystems` on, `AIElectronicWarfareAdvisor` SHALL read the existing electronic-warfare module to score moves: a destination inside a hostile ECM bubble is penalized by `ecmAvoidanceWeight`; one that lets an ECM-suite or BAP-probe carrier cover more lancemates, or counter an enemy ECM source, earns `ecmCoverageWeight`. It SHALL only read EW state, SHALL NOT modify the EW module and SHALL NOT alter to-hit resolution.

#### Scenario: Bot avoids a hostile ECM bubble

- **GIVEN** an `Elite` unit choosing inside or outside a hostile bubble, otherwise equal
- **THEN** outside SHALL score higher

#### Scenario: ECM carrier is rewarded for covering the lance

- **GIVEN** an ECM carrier destination whose bubble covers two lancemates
- **THEN** it SHALL get a coverage bonus

#### Scenario: Awareness does not touch combat resolution

- **THEN** no to-hit number, weapon eligibility or combat-resolution path SHALL change, and the EW module SHALL be unchanged

### Requirement: AI Spotting and Vision Awareness

With `advancedSystems` on, `AIVisionAdvisor` SHALL read fog-of-war visibility to score moves: a destination that newly spots an unspotted enemy, or that breaks an enemy's spotting line to the mover, earns a bonus scaled by `visionWeight`. It SHALL only read fog-of-war, SHALL NOT modify it, and SHALL NOT hide enemy positions from the bot's planner.

#### Scenario: Bot repositions to scout an unspotted enemy

- **GIVEN** an `Elite` destination that newly spots a hidden enemy
- **THEN** it SHALL get a scouting bonus

#### Scenario: Bot values breaking an enemy's spotting line

- **GIVEN** one destination spotted by an enemy and one breaking that line, otherwise equal
- **THEN** the line-breaking one SHALL score higher

#### Scenario: Vision awareness does not modify fog-of-war

- **THEN** the fog-of-war module SHALL be unchanged and enemy positions SHALL stay fully available to the planner

### Requirement: BiomeGenerator Always Returns a Valid Biome

`BiomeGenerator` SHALL always return one of `temperate`, `desert`, `mountain`, `urban`. `'none'` is not in the `Biome` union and SHALL be rejected at the scenario-config validator; legacy callers passing `'none'` SHALL get `'temperate'` with a `console.warn`. (Playtest gap #5.)

**Priority**: Low

#### Scenario: Biome enum no longer accepts 'none'

**GIVEN** `const b: Biome = 'none'`
**THEN** compilation SHALL fail with a type error

#### Scenario: Legacy config with biome: 'none' falls back to temperate

**GIVEN** a legacy swarm config or scenario JSON with `biome: 'none'`
**WHEN** BiomeGenerator processes it
**THEN** it SHALL `console.warn` naming the caller and generate a `temperate` scenario

#### Scenario: Scenario-config validator rejects 'none'

**GIVEN** a scenario config with `biome: 'none'` posted to the API boundary
**THEN** the validator SHALL reject it with an error like `biome 'none' is no longer supported — use one of temperate, desert, mountain, urban`
**AND** the message SHALL reference this OpenSpec change as the migration path

#### Scenario: Phase-1 swarm matrix runs without 'none' references

**WHEN** the Phase-1 swarm-config sweep re-runs
**THEN** no config SHALL reference `biome: 'none'` and the legacy-fallback warning SHALL never fire

### Requirement: StateCycleDetector Includes Unit Positions

The StateCycleDetector snapshot key SHALL include each unit's `position`, so movement between turns is not a false cycle. (PT-001: the armor/structure/heat-only key flagged 96% of runs.)

**Priority**: High

#### Scenario: Same heat at different position is not a cycle

**GIVEN** a unit with `heat = 10`, `armor = 30`, `structure = 50` at `(3, 4)` on turn N and at `(4, 5)` on turn N+1
**THEN** the keys SHALL differ and no cycle SHALL be flagged

#### Scenario: Same state at same position is still a cycle

**GIVEN** a unit with `heat = 10` at `(3, 4)` on turns N and N+1 (no movement, no damage)
**THEN** the keys SHALL match and the detector MAY flag a candidate cycle

#### Scenario: PT-001 hit-rate drops below 5% after the fix

**WHEN** the Phase-1 smoke matrix re-runs with position-aware keys
**THEN** the detector hit rate SHALL be below 5%

### Requirement: TurnLimit Scales With Map Radius

The generator SHALL request the caller's explicit `turnLimit`, otherwise `max(50, mapRadius × 4)`. The [engine ceiling](#requirement-max_turns-engine-ceiling-set-to-100) still applies. Radius 26 requests 104 turns and permits at most 100.

**Priority**: Medium

#### Scenario: r12 default is unchanged

**GIVEN** `mapRadius: 12`, no `turnLimit`
**THEN** `turnLimit` SHALL be 50 (`max(50, 48)`)

#### Scenario: r20 default rises to 80

**GIVEN** `mapRadius: 20`, no `turnLimit`
**THEN** `turnLimit` SHALL be 80 and the Phase-1 r20 draw rate SHALL drop below 50%

#### Scenario: Explicit caller value still wins

**GIVEN** `mapRadius: 20, turnLimit: 50`
**THEN** `turnLimit` SHALL be 50

### Requirement: Programmatic Exclusion

The system SHALL provide a function to check whether a violation is a known limitation, and that suppression SHALL be opt-in per detector rather than applied to any violation whose message text matches a broad pattern. A violation SHALL be suppressed only when its emitting invariant is explicitly designated as a legacy generic detector via an allowlist of suppressible invariant names or an explicit legacy marker on the violation. A violation from any detector not so designated SHALL be surfaced. Category patterns used for classification SHALL match whole tokens or phrases so incidental substrings such as "discharge" matching a "charge" pattern, or "loss"/"close" matching a "los" pattern, do NOT trigger a known-limitation classification.

**Priority**: Critical

#### Scenario: Exclude known limitation

**GIVEN** violation for physical attack (not implemented)
**WHEN** calling `isKnownLimitation(violation)`
**THEN** function SHALL return true
**AND** violation SHALL NOT be reported as bug

#### Scenario: New detector is surfaced, not swallowed by substring bleed

- **GIVEN** a newly-added detector with an invariant name not on the suppressible-legacy allowlist, whose violation message contains an incidental combat-adjacent substring
- **WHEN** the violation is passed to `isKnownLimitation` / `filterKnownLimitations` / `partitionViolations`
- **THEN** the violation SHALL be surfaced as a potential bug, NOT classified as a known limitation
- **AND** the broad-pattern substring match alone SHALL NOT suppress it.

#### Scenario: Legacy generic detector remains suppressible by explicit opt-in

- **GIVEN** a violation emitted by an invariant explicitly designated as a legacy generic detector on the suppressible allowlist or carrying the explicit legacy marker
- **WHEN** the violation is filtered
- **THEN** it SHALL be classified as a known limitation and excluded from bug reports
- **AND** retiring or relabeling that legacy detector SHALL update the classification accordingly, in lockstep with the per-category contract traps.

### Requirement: Perf Budget Blocking PR Lane

The system SHALL execute the simulation wall-clock perf-budget assertions in a blocking pull-request lane, so a performance regression fails a pull request rather than only the non-gating nightly run.

#### Scenario: Perf budgets run on PRs in a dedicated uncontended job

- **GIVEN** the `perfIt` wall-clock budget assertions in `src/simulation/__tests__/simulation.test.ts`
- **WHEN** a pull request runs CI
- **THEN** a required PR job SHALL run `simulation.test.ts` with the perf budgets enabled via `SIMULATION_PERF_ASSERTIONS=true`, in a dedicated runner that is NOT the contended unit-test shard lane
- **AND** the job SHALL use PR-sized wall-clock budget caps so it stays within the PR time budget while still failing on gross regressions.

#### Scenario: Perf-budget job is enforced by branch protection

- **GIVEN** the perf-budget PR job
- **WHEN** the `lint-and-test` aggregator evaluates its dependencies
- **THEN** the perf-budget job SHALL be a member of the aggregator's required `needs` set
- **AND** a perf regression SHALL therefore fail the branch-protection required check, not only the nightly lane.

### Requirement: Simulation Throughput Stays Within Budget

The swarm-throughput regression-guard workload (`src/simulation/__tests__/swarm-throughput.test.ts`) SHALL complete within its configured wall-clock budget at both the CI perf-smoke scale and the nightly full-scale, so that a refactor of the movement / pathfinding inner loop that inflates per-run allocation or property-access cost fails as a regression rather than silently degrading simulation throughput.

At the CI perf-smoke scale, the workload SHALL complete `SWARM_THROUGHPUT_RUN_COUNT` sequential runs within `SWARM_THROUGHPUT_TIME_BUDGET_MS` using the values the perf-smoke step of the `simulation-checks` job sets in `.github/workflows/pr-checks.yml`. At the nightly full-scale, the workload SHALL complete the spec'd 1,000-run proof within the `SWARM_THROUGHPUT_TIME_BUDGET_MS` the `full-statistical-proofs` job sets in `.github/workflows/nightly-validation.yml`.

These budgets are the existing regression ceilings and SHALL NOT be widened by a change whose purpose is to recover throughput: a throughput regression SHALL be fixed at its source (allocation, memoization, or static binding), not absorbed by a larger budget.

The runner-level 1,000-run / 60-second throughput target and the worker-thread-freeness guarantee remain owned by the `quick-session` capability's "CLI Swarm Runner" requirement ("Throughput target met for 1,000 runs"). This requirement governs the regression-guard workload and its CI / nightly budget enforcement only, and does not restate the runner target.

**Priority**: High

#### Scenario: Perf-smoke swarm-throughput workload stays within the CI budget

- **GIVEN** the perf-smoke step of the `simulation-checks` job runs `swarm-throughput.test.ts` with `SWARM_THROUGHPUT_RUN_COUNT` and `SWARM_THROUGHPUT_TIME_BUDGET_MS` set to the PR perf-smoke values (25 runs / 15000 ms)
- **WHEN** the workload executes the configured number of sequential simulation runs
- **THEN** the total wall-clock time SHALL be less than `SWARM_THROUGHPUT_TIME_BUDGET_MS`
- **AND** the assertion SHALL fail loudly if a movement / pathfinding regression pushes the per-run cost above the budget

#### Scenario: Nightly full-scale 1,000-run budget is restored and preserved

- **GIVEN** the `full-statistical-proofs` nightly job runs `swarm-throughput.test.ts` with `SWARM_THROUGHPUT_RUN_COUNT=1000`
- **WHEN** the 1,000 sequential runs complete
- **THEN** the total wall-clock time SHALL be less than the nightly `SWARM_THROUGHPUT_TIME_BUDGET_MS` (180000 ms)
- **AND** this budget SHALL remain unchanged by this recovery change (no budget widening)

#### Scenario: Movement / pathfinding refactor must not regress per-run throughput

- **GIVEN** a change that decomposes, extracts, or re-exports symbols consumed by the A* movement inner loop — the step-cost helpers (`getMovementStepCostBreakdown` and its extracted `summarizeMovementTerrain` / `movementElevationStepCost` helpers), the terrain decoder (`terrainFeaturesFromString`), or the `TerrainType` re-export path
- **WHEN** the swarm-throughput workload's per-run cost is measured before and after the change on the same machine
- **THEN** the after per-run cost SHALL NOT exceed the pre-change per-run band
- **AND** any regression SHALL be recovered at its source rather than by widening the budget

#### Scenario: Hot-loop helpers avoid per-hex-step heap allocation

- **GIVEN** the A* neighbor-expansion loop in `findPath` (`src/utils/gameplay/movement/pathfinding.ts`), which evaluates the per-hex step cost for every candidate destination
- **WHEN** the step-cost helpers are invoked per hex per step
- **THEN** the helpers SHALL NOT allocate a fresh per-call options object or per-call result object for each invocation on the hot path
- **AND** `findPath` itself SHALL remain functionally unchanged — its throughput recovers from the reduced allocation / GC pressure of its callees, not from edits to the pathfinder

### Requirement: Statistical Validation On Main And Nightly

The system SHALL validate game balance through statistical analysis. The statistical combat proofs, with a batch large enough to exercise the existence assertions, SHALL run on every push to main and on the nightly schedule as a step of a job in the `lint-and-test` aggregator's `needs` set, so a statistical regression fails the required check on main for the push that introduced it and on the next nightly run. Pull-request runs SHALL NOT execute them: the batch costs about three minutes on most combat-touching pull requests, and main and nightly carry it instead (CI-SPEED, 2026-11-04). The main-push batch MAY be bounded by CI-sized time caps; the full nightly batch is retained as the high-confidence run.

**Priority**: High

#### Scenario: Win rate distribution

**GIVEN** 1000 simulations with balanced forces
**WHEN** computing win rates
**THEN** player wins SHALL be 40-60%
**AND** opponent wins SHALL be 40-60%
**AND** draws SHALL be <10%

#### Scenario: Violation rate threshold

**GIVEN** 1000 simulations
**WHEN** counting violations
**THEN** critical violations SHALL be <5% of games
**AND** all violations SHALL be reproducible with seed

#### Scenario: Statistical proofs run on every main push and nightly

- **GIVEN** the PR Checks configuration
- **WHEN** it runs for a push to main, the nightly schedule or a manual dispatch
- **THEN** a job in the `lint-and-test` aggregator's `needs` set SHALL execute the statistical proofs with `SIMULATION_COUNT >= STATISTICAL_PROOF_GAME_MIN`, so the existence assertions actually run
- **AND** a failing proof SHALL fail that run's `Lint and Test` check

#### Scenario: Pull requests do not run the statistical batch

- **GIVEN** the PR Checks configuration
- **WHEN** it runs for a pull request
- **THEN** the statistical proof step SHALL NOT execute
- **AND** every other combat check the pull request's changes trigger SHALL still run

#### Scenario: A statistical regression is caught on main

- **GIVEN** a merged change that breaks a statistical existence assertion
- **WHEN** the push to main, or the next nightly run, executes PR Checks
- **THEN** its statistical proof step SHALL fail
- **AND** that run's `Lint and Test` check SHALL conclude failure, so main shows red at that commit range

### Requirement: Standalone Runner Log Playback Scope

Standalone runner-log replay SHALL provide ordered deterministic playback of the
supplied event history. This guarantee SHALL NOT be interpreted as equality with
runner-private unit state or as a guarantee of authoritative resume. This scope
statement does not add a runtime admission fence.

#### Scenario: Repeated playback of a real-bot runner log

- **GIVEN** a completed standalone runner log starting with `GameCreated`
- **WHEN** the same game identifier and unchanged ordered events are replayed twice
- **THEN** both derived states SHALL be strictly equal
- **AND** replay SHALL preserve the supplied events without mutation
- **AND** roster identity, emitted turn boundaries and terminal interpretation SHALL follow that history

#### Scenario: Characterize the current private-state gap

- **GIVEN** seeds 1 through 8, four hydrated Atlas AS7-D units, ten turns and map radius 4
- **WHEN** each real runner's last invariant-checked units (the final End phase, or for seed 4, which ends during turn 6, the state after its last weapon attack) are compared with replayed units
- **THEN** the current characterization SHALL record fired-weapon differences for 17 of 32 units and phase-damage differences for 7 of 32
- **AND** all 32 runner units SHALL lack `activeMASC`, `empInterferenceTurns` and `empShutdownTurns` own keys while replayed units SHALL carry explicit false/zero defaults
- **AND** a future fix SHALL deliberately update the affected characterization rather than treating these differences as permanent game rules

#### Scenario: Stand-still playback is insufficient fidelity evidence

- **GIVEN** a stand-still log whose transient fields remain cleared
- **WHEN** its cleared field values agree with runner values
- **THEN** that observation SHALL NOT establish runner-private unit-state equality, matching key presence or authoritative resume

### Requirement: Shared deployment for new simulations

The simulation and interactive engine SHALL use the common deployment rules for new battles. The opening SHALL retain the seed, effective choices and resolved starting placements. Review SHALL use the recorded positions.

#### Scenario: A proposed starting position is off the board

- **WHEN** the engine can place the unit in a free legal hex in its deployment half
- **THEN** a repeated launch with the same inputs selects the same position
- **AND** previously recorded games keep their original events and results
