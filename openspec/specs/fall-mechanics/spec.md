# fall-mechanics Specification

## Purpose

Defines falls: damage formula and 5-point clusters, direction roll, prone state, pilot damage and consciousness, standing up, prone to-hit effects, PSR-failure wiring and injectable dice.

## Requirements

### Requirement: Fall Damage Calculation

Fall damage SHALL be `ceil(weight / 10) × (fallHeight + 1)`, applied in 5-point clusters, each rolled on the fall direction's hit-location table.

#### Scenario: 80-ton mech falls from standing (height 0)

- **WHEN** an 80-ton mech falls with fallHeight 0
- **THEN** damage SHALL be `8 × 1 = 8`, as clusters of 5 and 3

#### Scenario: 60-ton mech falls from elevation 2

- **WHEN** a 60-ton mech falls with fallHeight 2
- **THEN** damage SHALL be `6 × 3 = 18`, as three 5s and a 3

#### Scenario: Damage applied in 5-point clusters

- **WHEN** 18 fall damage applies
- **THEN** it SHALL be grouped 5, 5, 5, 3, each rolled on the fall-direction table

### Requirement: Fall Direction Determination

MekStation SHALL subtract one from the seeded 1d6 to obtain the facing offset. All clusters use the same hit table. Offsets 0, 1–2, 3 and 4–5 denote front, right, rear and left respectively (MegaMek 48fcb2f64, TWGameManager.java:24779–24824).

#### Scenario: Fall direction roll

- **WHEN** 1d6 is rolled for direction
- **THEN** 1 SHALL be forward, 2–3 right, 4 backward and 5–6 left

#### Scenario: Fall direction determines hit table

- **WHEN** direction is "forward"
- **THEN** all clusters SHALL use the front table
- **WHEN** direction is "right"
- **THEN** all clusters SHALL use the right-side table

### Requirement: Prone State Management

A fallen unit SHALL become `prone: true` with facing set to the fall direction, and SHALL NOT run or jump until it stands.

#### Scenario: Unit set to prone after fall

- **WHEN** a unit falls
- **THEN** `prone` SHALL be true and facing SHALL match the fall direction

#### Scenario: Prone unit cannot run or jump

- **WHEN** a prone unit starts movement
- **THEN** it SHALL NOT run or jump until it stands

### Requirement: Pilot Damage from Falls

Each fall SHALL deal 1 pilot damage, increment pilotWounds and require a consciousness check (2d6 ≥ threshold). Failing it SHALL knock the pilot out, leaving the unit inoperable until they recover.

#### Scenario: Pilot takes 1 damage from fall

- **WHEN** a unit falls
- **THEN** the pilot SHALL take 1, pilotWounds SHALL increment, and a consciousness check (2d6 ≥ threshold) SHALL be required

#### Scenario: Pilot knocked unconscious from fall

- **WHEN** the pilot fails that check
- **THEN** they SHALL be unconscious and the unit inoperable until they recover

### Requirement: Standing Up Rules

Standing SHALL cost the unit's full walking MP (no further movement that turn) and require a PSR. Success clears prone and allows normal action (firing, etc.); failure keeps the unit prone, still spends the MP, and forbids moving or retrying that turn.

#### Scenario: Standing up costs full walking MP

- **WHEN** a prone unit tries to stand
- **THEN** it SHALL spend all walking MP and SHALL NOT move further that turn

#### Scenario: Successful stand-up PSR

- **WHEN** the stand PSR succeeds
- **THEN** the unit SHALL no longer be prone and MAY act normally that turn

#### Scenario: Failed stand-up PSR

- **WHEN** the stand PSR fails
- **THEN** it SHALL stay prone, the MP SHALL be spent, and it SHALL NOT move or retry that turn

### Requirement: Prone Combat Effects

A prone attacker SHALL get +2. Attacks on a prone target SHALL get −2 from an adjacent hex and +1 from range > 1.

#### Scenario: Attacker is prone

- **WHEN** a prone unit attacks
- **THEN** it SHALL get +2

#### Scenario: Target is prone at adjacent range

- **WHEN** a prone target is attacked from adjacent
- **THEN** the attack SHALL get −2

#### Scenario: Target is prone at range greater than 1

- **WHEN** a prone target is attacked from range > 1
- **THEN** the attack SHALL get +1

### Requirement: Injectable Randomness for Falls

Fall direction, damage clusters and hit locations SHALL use the injectable DiceRoller.

#### Scenario: Deterministic fall resolution

- **WHEN** falls resolve with a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL give identical direction, locations and damage

### Requirement: Fall Invoked From PSR Failure

Every failed PSR resolution SHALL invoke `applyFall` (`src/utils/gameplay/fallMechanics.ts`), emit `UnitFell`, roll direction with 1d6 on the seeded RNG, and apply damage per Fall Damage Calculation.

#### Scenario: PSR failure calls applyFall

- **WHEN** a failed PSR is processed
- **THEN** `applyFall(unit, fallContext)` SHALL run and `UnitFell` SHALL emit

#### Scenario: Fall direction rolled via seeded RNG

- **WHEN** a falling mech's direction is determined
- **THEN** a seeded 1d6 SHALL follow Fall Direction Determination

#### Scenario: Fall damage computed and applied in 5-point clusters

- **WHEN** an 80-ton mech falls from standing
- **THEN** the total SHALL be 8, as clusters of 5 and 3, each on the fall-direction table

#### Scenario: Fall from elevation adds to damage

- **WHEN** a 60-ton mech falls from elevation 2
- **THEN** the total SHALL be 18, as three 5s and a 3

### Requirement: Pilot Damage From Falling

A fall SHALL deal 1 pilot damage, queue a consciousness check and emit `PilotHit` with source `Fall`.

#### Scenario: Fall applies pilot damage

- **WHEN** fall resolution completes
- **THEN** the pilot SHALL take 1, a consciousness check SHALL be queued, and `PilotHit { source: 'Fall' }` SHALL emit

### Requirement: Prone State Tracking and Standing Up

A fallen mech SHALL be marked prone. Standing SHALL cost walking MP and need an `AttemptStand` PSR; success sets `prone: false` and emits `UnitStood`, failure keeps it prone, still spends MP, and emits no `UnitStood`.

#### Scenario: Unit marked prone after fall

- **WHEN** fall resolution completes
- **THEN** unit state SHALL set `prone: true`

#### Scenario: Successful stand-up

- **WHEN** the stand PSR succeeds in movement
- **THEN** `prone` SHALL be false, walk MP consumed, and `UnitStood` emitted

#### Scenario: Failed stand-up remains prone

- **WHEN** the stand PSR fails
- **THEN** the unit SHALL stay prone, MP SHALL be consumed, and no `UnitStood` SHALL emit
