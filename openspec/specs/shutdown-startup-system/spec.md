# shutdown-startup-system Specification

## Purpose

Defines Shutdown Startup System requirements for Shutdown Check, Automatic Shutdown, Shutdown Effects, and Startup Roll, preserving the source-of-truth scope introduced by archived change full-combat-parity.
## Requirements
### Requirement: Shutdown Check

At heat level 14 or above, the system SHALL perform a shutdown check during the heat phase by rolling 2d6 against a target number calculated as `4 + floor((heat - 14) / 4) * 2`.

#### Scenario: Shutdown check at heat 14

- **WHEN** a unit has heat level 14 during the heat phase
- **THEN** the shutdown target number SHALL be `4 + floor((14 - 14) / 4) * 2 = 4`
- **AND** a 2d6 roll of 4 or higher SHALL avoid shutdown

#### Scenario: Shutdown check at heat 18

- **WHEN** a unit has heat level 18 during the heat phase
- **THEN** the shutdown target number SHALL be `4 + floor((18 - 14) / 4) * 2 = 6`
- **AND** a 2d6 roll of 6 or higher SHALL avoid shutdown

#### Scenario: Shutdown check at heat 22

- **WHEN** a unit has heat level 22 during the heat phase
- **THEN** the shutdown target number SHALL be `4 + floor((22 - 14) / 4) * 2 = 8`

#### Scenario: Shutdown check at heat 26

- **WHEN** a unit has heat level 26 during the heat phase
- **THEN** the shutdown target number SHALL be `4 + floor((26 - 14) / 4) * 2 = 10`

### Requirement: Automatic Shutdown

At heat level 30 or above, the system SHALL automatically shut down the unit without a roll.

#### Scenario: Auto shutdown at heat 30

- **WHEN** a unit's heat level reaches 30 or above
- **THEN** the unit SHALL automatically shut down
- **AND** no shutdown avoidance roll SHALL be permitted
- **AND** a ShutdownCheck event SHALL be emitted with automatic=true

### Requirement: Shutdown Effects

A shutdown unit SHALL be unable to move, fire, or take any actions, but SHALL still be targetable normally.

#### Scenario: Shutdown unit cannot act

- **WHEN** a unit is in shutdown state
- **THEN** the unit SHALL NOT be permitted to move
- **AND** the unit SHALL NOT be permitted to fire weapons
- **AND** the unit SHALL NOT be permitted to make physical attacks

#### Scenario: Shutdown unit can be targeted

- **WHEN** an attacker targets a shutdown unit
- **THEN** the attack SHALL be resolved normally
- **AND** the shutdown unit SHALL provide no additional defensive bonuses

#### Scenario: Shutdown triggers PSR

- **WHEN** a unit shuts down
- **THEN** a PSR SHALL be triggered with target number 3
- **AND** if the PSR fails, the unit SHALL fall

### Requirement: Startup Roll

A shutdown unit SHALL attempt to restart at the beginning of its turn by rolling 2d6 against the same shutdown target number.

#### Scenario: Successful startup

- **WHEN** a shutdown unit rolls 2d6 at the beginning of its turn and meets or exceeds the shutdown TN
- **THEN** the unit SHALL restart successfully
- **AND** the unit SHALL be able to act normally for the remainder of that turn
- **AND** a StartupAttempt event SHALL be emitted with success=true

#### Scenario: Failed startup

- **WHEN** a shutdown unit rolls 2d6 at the beginning of its turn and rolls below the shutdown TN
- **THEN** the unit SHALL remain shutdown for this turn
- **AND** the unit SHALL NOT be able to move, fire, or act
- **AND** a StartupAttempt event SHALL be emitted with success=false

### Requirement: Shutdown Override

The system SHALL permit a pilot to attempt to override an automatic shutdown by accepting a consciousness check risk. The override choice SHALL be presented when the automatic-shutdown trigger fires and the pilot is conscious.

#### Scenario: Override shutdown attempt

- **WHEN** a pilot chooses to override an automatic shutdown
- **THEN** the pilot SHALL make a consciousness check
- **AND** if the consciousness check succeeds, the unit SHALL remain operational
- **AND** if the consciousness check fails, the unit SHALL shut down and the pilot is knocked unconscious

### Requirement: Hot Dog SPA Interaction

The Hot Dog special pilot ability SHALL reduce heat startup and shutdown target numbers by 1 without changing the heat 14 shutdown-check threshold.

#### Scenario: Hot Dog preserves shutdown threshold

- **WHEN** a pilot with the Hot Dog SPA has heat level 14
- **THEN** a shutdown check SHALL be required

#### Scenario: Hot Dog modifies shutdown TN

- **WHEN** a pilot with Hot Dog SPA has heat level 14
- **THEN** the shutdown TN calculation SHALL use `4 + floor((14 - 14) / 4) * 2 - 1 = 3`

### Requirement: Shutdown State in Game State

The system SHALL track shutdown state as a boolean field on the unit's game state.

#### Scenario: Shutdown state persistence

- **WHEN** a unit shuts down
- **THEN** `IUnitGameState.shutdown` SHALL be set to true
- **AND** the state SHALL persist across turns until a successful startup

#### Scenario: Startup clears shutdown state

- **WHEN** a unit successfully starts up
- **THEN** `IUnitGameState.shutdown` SHALL be set to false

### Requirement: Injectable Randomness for Shutdown/Startup

All shutdown and startup rolls SHALL use injectable DiceRoller for deterministic testing.

#### Scenario: Deterministic shutdown resolution

- **WHEN** resolving shutdown checks with a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL produce identical shutdown/startup outcomes

### Requirement: Shutdown Check Fired During Heat Phase

When a unit's heat is >= 14, the heat phase SHALL fire the shutdown check using TN `4 + floor((heat - 14) / 4) * 2` on a 2d6 roll.

#### Scenario: Heat phase fires shutdown check at heat 14

- **GIVEN** a unit with heat 14
- **WHEN** the heat phase runs
- **THEN** a shutdown check SHALL fire with TN 4

#### Scenario: Heat phase fires shutdown check at heat 22

- **GIVEN** a unit with heat 22
- **WHEN** the heat phase runs
- **THEN** the shutdown check TN SHALL be `4 + floor((22 - 14) / 4) * 2 = 8`

#### Scenario: Failure marks unit shut down

- **GIVEN** a unit with heat 18 rolling 5 on 2d6
- **WHEN** the shutdown check resolves
- **THEN** the unit SHALL be marked shut down
- **AND** a `HeatShutdown` event SHALL be emitted

### Requirement: Startup Roll Offered on Subsequent Turn

A shut-down unit SHALL get a startup roll at the start of each subsequent turn using the shutdown TN at its current heat (provided heat < 30).

#### Scenario: Startup succeeds and unit re-activates

- **GIVEN** a shut-down unit at heat 15
- **WHEN** the startup step runs with 2d6 roll 10 vs TN 4
- **THEN** the unit SHALL be marked active
- **AND** a `HeatStartup` event SHALL be emitted

#### Scenario: Startup still blocked at heat >= 30

- **GIVEN** a shut-down unit at heat 30
- **WHEN** the startup step runs
- **THEN** no roll SHALL be offered
- **AND** the unit SHALL remain shut down

### Requirement: EMP-Gated Heat Startup

During heat resolution, a shut-down unit SHALL remain shut down and SHALL NOT
emit a StartupAttempt while empShutdownTurns is positive. Both the session and
standalone runner SHALL decrement the timer once per new turn, clamped at zero.
When the timer reaches zero and heat is below HEAT_THRESHOLDS.AUTO_SHUTDOWN,
the unit SHALL use the existing automatic or rolled startup target. A KO pilot
SHALL fail a required startup roll without consuming startup dice; automatic
startup below the shutdown-check threshold SHALL remain permitted.

#### Scenario: EMP duration expires

- **GIVEN** an EMP-shut-down unit with two rounds remaining
- **WHEN** heat resolves before expiry
- **THEN** no startup event or startup dice SHALL occur
- **WHEN** two subsequent new-turn boundaries reduce the timer to zero
- **THEN** startup SHALL be eligible at that turn's heat resolution

#### Scenario: KO pilot cannot roll startup

- **GIVEN** a shut-down unit with zero EMP rounds and a KO pilot
- **WHEN** heat requires a startup roll
- **THEN** startup SHALL fail without consuming startup dice
- **AND** automatic startup at heat below the shutdown-check threshold SHALL
  remain permitted

### Requirement: Exclusive Heat Shutdown Checks

Heat resolution SHALL select startup or shutdown checking from the unit's
pre-startup state. An already-shut-down unit, including one that just restarted,
SHALL NOT make a shutdown check in the same heat resolution. Replays of recorded
match events SHALL continue to apply recorded StartupAttempt.success values without
recalculating startup eligibility.

#### Scenario: Restart does not trigger another shutdown check

- **GIVEN** a shut-down unit eligible for rolled startup
- **WHEN** its startup attempt succeeds or fails
- **THEN** no second shutdown roll, ShutdownCheck event, or shutdown PSR SHALL
  be added during that heat resolution

#### Scenario: Old premature startup remains authoritative

- **GIVEN** recorded EMP shutdown and successful StartupAttempt events before expiry
- **WHEN** the journal is replayed or recovered
- **THEN** the recorded successful startup SHALL still clear shutdown
- **AND** subsequent live resolution SHALL follow EMP-Gated Heat Startup
