# shutdown-startup-system Specification

## Purpose

Defines heat shutdown checks, automatic shutdown, shutdown effects, startup rolls, override, Hot Dog, shutdown state, injectable dice, EMP-gated startup and exclusive startup/shutdown checks per heat resolution.

## Requirements

### Requirement: Shutdown Check

At heat ≥ 14 the heat phase SHALL roll 2d6 against TN `4 + floor((heat - 14) / 4) * 2`; a roll ≥ TN avoids shutdown.

#### Scenario: Shutdown check at heat 14

- **WHEN** heat is 14
- **THEN** TN SHALL be 4 and 2d6 ≥ 4 SHALL avoid shutdown

#### Scenario: Shutdown check at heat 18

- **WHEN** heat is 18
- **THEN** TN SHALL be 6 and 2d6 ≥ 6 SHALL avoid shutdown

#### Scenario: Shutdown check at heat 22

- **WHEN** heat is 22
- **THEN** TN SHALL be 8

#### Scenario: Shutdown check at heat 26

- **WHEN** heat is 26
- **THEN** TN SHALL be 10

### Requirement: Automatic Shutdown

At heat ≥ 30 the unit SHALL shut down with no roll.

#### Scenario: Auto shutdown at heat 30

- **WHEN** heat reaches 30+
- **THEN** the unit SHALL shut down with no avoidance roll and `ShutdownCheck { automatic: true }` SHALL emit

### Requirement: Shutdown Effects

A shutdown unit SHALL NOT move, fire or make physical attacks, SHALL be targeted normally with no extra defensive bonus, and shutting down SHALL trigger a TN 3 PSR whose failure makes it fall.

#### Scenario: Shutdown unit cannot act

- **WHEN** a unit is shut down
- **THEN** it SHALL NOT move, fire or make physical attacks

#### Scenario: Shutdown unit can be targeted

- **WHEN** a shutdown unit is attacked
- **THEN** the attack SHALL resolve normally with no extra defensive bonus

#### Scenario: Shutdown triggers PSR

- **WHEN** a unit shuts down
- **THEN** a TN 3 PSR SHALL trigger and failure SHALL make it fall

### Requirement: Startup Roll

A shutdown unit SHALL roll 2d6 at the start of its turn against the shutdown TN; success restarts it to act normally that turn, failure keeps it shut down and inactive. Both SHALL emit `StartupAttempt` with `success`.

#### Scenario: Successful startup

- **WHEN** the start-of-turn roll meets or beats the TN
- **THEN** the unit SHALL restart, act normally that turn, and emit `StartupAttempt { success: true }`

#### Scenario: Failed startup

- **WHEN** the roll is below the TN
- **THEN** the unit SHALL stay shut down this turn, unable to move, fire or act, and emit `StartupAttempt { success: false }`

### Requirement: Shutdown Override

When automatic shutdown triggers and the pilot is conscious, the pilot SHALL be offered an override at the cost of a consciousness check: success keeps the unit operational; failure shuts it down and knocks the pilot unconscious.

#### Scenario: Override shutdown attempt

- **WHEN** a pilot overrides an automatic shutdown
- **THEN** a consciousness check SHALL be made; success keeps the unit operational, failure shuts it down with the pilot unconscious

### Requirement: Hot Dog SPA Interaction

Hot Dog SHALL reduce startup and shutdown TNs by 1 without changing the heat-14 check threshold.

#### Scenario: Hot Dog preserves shutdown threshold

- **WHEN** a Hot Dog pilot is at heat 14
- **THEN** a shutdown check SHALL still be required

#### Scenario: Hot Dog modifies shutdown TN

- **WHEN** a Hot Dog pilot is at heat 14
- **THEN** TN SHALL be `4 + 0 − 1 = 3`

### Requirement: Shutdown State in Game State

Shutdown SHALL be the boolean `IUnitGameState.shutdown`, true from shutdown until a successful startup.

#### Scenario: Shutdown state persistence

- **WHEN** a unit shuts down
- **THEN** `shutdown` SHALL be true and persist across turns until a successful startup

#### Scenario: Startup clears shutdown state

- **WHEN** a unit starts up
- **THEN** `shutdown` SHALL be false

### Requirement: Injectable Randomness for Shutdown/Startup

All shutdown and startup rolls SHALL use the injectable DiceRoller.

#### Scenario: Deterministic shutdown resolution

- **WHEN** checks resolve with a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL give identical outcomes

### Requirement: Shutdown Check Fired During Heat Phase

At heat ≥ 14 the heat phase SHALL fire the 2d6 shutdown check with TN `4 + floor((heat - 14) / 4) * 2`; failure marks the unit shut down and emits `HeatShutdown`.

#### Scenario: Heat phase fires shutdown check at heat 14

- **WHEN** the heat phase runs at heat 14
- **THEN** a check SHALL fire with TN 4

#### Scenario: Heat phase fires shutdown check at heat 22

- **WHEN** the heat phase runs at heat 22
- **THEN** TN SHALL be 8

#### Scenario: Failure marks unit shut down

- **WHEN** a unit at heat 18 rolls 5
- **THEN** it SHALL be shut down and `HeatShutdown` SHALL emit

### Requirement: Startup Roll Offered on Subsequent Turn

A shut-down unit SHALL get a startup roll each later turn against the shutdown TN at its current heat, only while heat < 30.

#### Scenario: Startup succeeds and unit re-activates

- **WHEN** a shut-down unit at heat 15 rolls 10 vs TN 4
- **THEN** it SHALL be active and `HeatStartup` SHALL emit

#### Scenario: Startup still blocked at heat >= 30

- **WHEN** the startup step runs at heat 30
- **THEN** no roll SHALL be offered and the unit SHALL stay shut down

### Requirement: EMP-Gated Heat Startup

While `empShutdownTurns` > 0, heat resolution SHALL keep the unit shut down with no `StartupAttempt`. Session and standalone runner SHALL each decrement the timer once per new turn, clamped at 0. At 0, with heat below `HEAT_THRESHOLDS.AUTO_SHUTDOWN`, the existing automatic or rolled startup SHALL apply. A KO pilot SHALL fail a required startup roll without consuming dice; automatic startup below the shutdown-check threshold SHALL remain permitted.

#### Scenario: EMP duration expires

- **GIVEN** an EMP-shut-down unit with two rounds left
- **WHEN** heat resolves before expiry
- **THEN** no startup event or dice SHALL occur
- **WHEN** two new-turn boundaries bring the timer to 0
- **THEN** startup SHALL be eligible at that turn's heat resolution

#### Scenario: KO pilot cannot roll startup

- **WHEN** a shut-down unit with 0 EMP rounds and a KO pilot needs a startup roll
- **THEN** startup SHALL fail without consuming dice, while automatic startup below the shutdown-check threshold SHALL remain permitted

### Requirement: Exclusive Heat Shutdown Checks

Heat resolution SHALL choose startup or shutdown checking from the unit's pre-startup state; an already-shut-down unit, even one that just restarted, SHALL NOT make a shutdown check in the same resolution. Replays SHALL apply recorded `StartupAttempt.success` values without recomputing eligibility.

#### Scenario: Restart does not trigger another shutdown check

- **WHEN** a shut-down unit's rolled startup succeeds or fails
- **THEN** no second shutdown roll, `ShutdownCheck` or shutdown PSR SHALL be added in that resolution

#### Scenario: Old premature startup remains authoritative

- **GIVEN** recorded EMP shutdown and successful `StartupAttempt` events before expiry
- **WHEN** the journal is replayed or recovered
- **THEN** the recorded startup SHALL still clear shutdown, and later live resolution SHALL follow EMP-Gated Heat Startup
