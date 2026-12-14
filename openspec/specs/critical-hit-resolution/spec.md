# critical-hit-resolution Specification

## Purpose

Defines critical hit determination, slot selection, component effects (engine, gyro, cockpit, sensors, actuators, weapons, heat sinks, jump jets), TAC processing, cascades and injectable dice.

## Requirements

### Requirement: Critical Hit Roll Resolution

When internal structure is exposed, the system SHALL roll 2d6 on the determination table: 2-7 → 0 crits, 8-9 → 1, 10-11 → 2, 12 → location-dependent (limb blown off with all components and location destroyed; head destroyed, pilot killed; CT/LT/RT 3 crits).

#### Scenario: Standard critical hit determination roll

- **WHEN** 2d6 is rolled on exposed structure
- **THEN** 2-7 SHALL give 0, 8-9 one, 10-11 two, and 12 a location-dependent result

#### Scenario: Roll of 12 on a limb (arm or leg)

- **WHEN** an arm or leg rolls 12
- **THEN** the limb SHALL be blown off (all components and the location destroyed)

#### Scenario: Roll of 12 on the head

- **WHEN** the head rolls 12
- **THEN** the head SHALL be destroyed and the pilot killed

#### Scenario: Roll of 12 on a torso location

- **WHEN** CT, LT or RT rolls 12
- **THEN** 3 crits SHALL apply to that torso

### Requirement: Critical Slot Selection

Each crit SHALL pick a slot by uniform random draw over all slots in the location, re-drawing on empty or destroyed slots until a live one is found. Every index SHALL be reachable with no modulo bias, using the injected DiceRoller so seeds reproduce. If all occupied slots are destroyed, remaining crits SHALL have no effect. Each selection hitting a multi-slot component SHALL count as one hit on it.

#### Scenario: Random slot selection from occupied slots

- **WHEN** N crits apply to a location
- **THEN** each SHALL hit the component in a random occupied, non-destroyed slot, with no effect once all are destroyed

#### Scenario: Multi-slot component receives one hit

- **WHEN** a selected slot belongs to a 3-slot weapon
- **THEN** that selection SHALL be one hit, and further selections on it SHALL be additional hits

#### Scenario: Every live slot index is reachable

- **GIVEN** a 12-slot location with 8 live occupied slots including indexes 6 and 7
- **WHEN** slots are selected across the dice source's full range
- **THEN** indexes 6 and 7 SHALL be selectable and last-placed ammo or heat sinks SHALL NOT be unreachable

### Requirement: Engine Critical Hit Effects

Each engine crit SHALL add +5 heat per turn (cumulative) and increment engineHits; the third SHALL destroy the unit.

#### Scenario: First engine critical hit

- **WHEN** the engine takes its first crit
- **THEN** heat SHALL rise +5 per turn and engineHits SHALL be 1

#### Scenario: Second engine critical hit

- **WHEN** it takes a second
- **THEN** heat SHALL be +10 per turn and engineHits 2

#### Scenario: Third engine critical hit destroys unit

- **WHEN** it takes a third
- **THEN** the unit SHALL be destroyed immediately and `UnitDestroyed` emitted

### Requirement: Gyro Critical Hit Effects

Each gyro crit SHALL add +3 to all PSRs; the first SHALL force an immediate PSR to avoid falling. A second hit on a standard gyro SHALL destroy it, the unit SHALL fall automatically and be unable to stand for the rest of the game.

#### Scenario: First gyro critical hit

- **WHEN** the gyro takes its first crit
- **THEN** PSRs SHALL get +3 and an immediate PSR SHALL be made to avoid falling

#### Scenario: Second gyro critical hit

- **WHEN** a standard gyro takes its second crit
- **THEN** it SHALL be destroyed, the unit SHALL fall, and it SHALL be unable to stand for the rest of the game

### Requirement: Cockpit Critical Hit Effects

A cockpit crit SHALL kill the pilot, render the unit inoperable and emit `PilotHit` with lethal=true.

#### Scenario: Cockpit takes critical hit

- **WHEN** the cockpit is crit
- **THEN** the pilot SHALL die, the unit SHALL be inoperable, and `PilotHit { lethal: true }` SHALL emit

### Requirement: Sensor Critical Hit Effects

Sensor crits SHALL penalize all the unit's attacks: first +1, second +2 total (not +3).

#### Scenario: First sensor critical hit

- **WHEN** sensors take their first crit
- **THEN** attacks SHALL get +1 and sensorHits SHALL be 1

#### Scenario: Second sensor critical hit

- **WHEN** they take a second
- **THEN** attacks SHALL get +2 total and sensorHits SHALL be 2

### Requirement: Actuator Critical Hit Effects

Each of the 8 actuator types SHALL have a distinct crit effect.

#### Scenario: Shoulder actuator destroyed

- **WHEN** a shoulder is crit
- **THEN** that arm SHALL NOT punch and its weapons SHALL get +4

#### Scenario: Upper arm actuator destroyed

- **WHEN** an upper arm is crit
- **THEN** that arm's weapons SHALL get +1 and its punch damage SHALL halve (round down)

#### Scenario: Lower arm actuator destroyed

- **WHEN** a lower arm is crit
- **THEN** that arm's weapons SHALL get +1 and its punch damage SHALL halve (round down)

#### Scenario: Hand actuator destroyed

- **WHEN** a hand is crit
- **THEN** that arm's weapons SHALL get +1 and it SHALL NOT use hand-requiring melee weapons

#### Scenario: Hip actuator destroyed

- **WHEN** a hip is crit
- **THEN** that leg SHALL NOT kick, every hex moved SHALL need a PSR, and MP SHALL halve

#### Scenario: Upper leg actuator destroyed

- **WHEN** an upper leg is crit
- **THEN** that leg's kicks SHALL get +2 and kick damage SHALL halve (round down)

#### Scenario: Lower leg actuator destroyed

- **WHEN** a lower leg is crit
- **THEN** that leg's kicks SHALL get +2 and kick damage SHALL halve (round down)

#### Scenario: Foot actuator destroyed

- **WHEN** a foot is crit
- **THEN** that leg's kicks SHALL get +1 and terrain PSRs SHALL get +1

### Requirement: Weapon Critical Hit Effects

A crit weapon SHALL be destroyed, unusable for the rest of the game, and added to `weaponsDestroyed`.

#### Scenario: Weapon destroyed by critical hit

- **WHEN** a weapon is crit
- **THEN** it SHALL be destroyed, unusable for the game, and listed in `weaponsDestroyed`

### Requirement: Heat Sink Critical Hit Effects

A crit heat sink SHALL be destroyed, cutting dissipation by 1 (single) or 2 (double) and incrementing `heatSinksDestroyed`.

#### Scenario: Heat sink destroyed by critical hit

- **WHEN** a heat sink is crit
- **THEN** it SHALL be destroyed, dissipation SHALL drop 1 (single) or 2 (double), and `heatSinksDestroyed` SHALL increment

### Requirement: Jump Jet Critical Hit Effects

A crit jump jet SHALL be destroyed, reducing max jump MP by 1 and incrementing `jumpJetsDestroyed`.

#### Scenario: Jump jet destroyed by critical hit

- **WHEN** a jump jet is crit
- **THEN** it SHALL be destroyed, max jump MP SHALL drop 1, and `jumpJetsDestroyed` SHALL increment

### Requirement: Through-Armor Critical (TAC) Processing

A hit-location roll of 2 SHALL trigger a TAC check at CT (front/rear), LT (left) or RT (right). The determination roll SHALL be made even with armor remaining, and indicated crits SHALL apply regardless of armor.

#### Scenario: TAC triggered on hit location roll of 2

- **WHEN** a hit-location roll is 2
- **THEN** a TAC check SHALL run at CT (front/rear), LT (left) or RT (right)

#### Scenario: TAC on location with remaining armor

- **WHEN** TAC triggers on a location with armor left
- **THEN** the determination roll SHALL still be made and its crits applied regardless of armor

### Requirement: Cascade Effects

Crits SHALL trigger cascades such as ammo explosions and PSRs. An ammo crit SHALL route through the ammo-explosion module on every path, including live resolver consumers of the `applyAmmoHit` marker, so explosion damage, CASE handling and pilot damage are applied, never silently dropped. Gyro, hip, upper/lower leg and foot crits SHALL trigger a PSR with the component's modifiers.

#### Scenario: Ammo critical triggers explosion

- **WHEN** an ammo bin is crit
- **THEN** an explosion SHALL trigger immediately, resolved by ammo-explosion-system

#### Scenario: Resolver ammo critical applies explosion damage

- **WHEN** a resolver-path crit lands on a loaded bin
- **THEN** the ammo-explosion module SHALL apply internal-structure damage at the bin's location, CASE/CASE-II and pilot damage SHALL follow ammo-explosion-system, and `AmmoExplosion` SHALL emit
- **AND** the slot SHALL NOT merely be marked destroyed with no damage

#### Scenario: Resolver ammo critical on empty bin is destroy-only

- **WHEN** a resolver-path crit lands on a 0-round bin
- **THEN** the slot SHALL be marked destroyed with no explosion damage and no `AmmoExplosion`

#### Scenario: Gyro or leg critical triggers PSR

- **WHEN** a gyro, hip, upper leg, lower leg or foot actuator is crit
- **THEN** a PSR SHALL trigger with that component's modifiers

### Requirement: Injectable Randomness for Critical Hits

All crit resolution, including slot selection, SHALL use the injectable DiceRoller.

#### Scenario: Deterministic critical hit resolution

- **WHEN** crits resolve with a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL give identical outcomes, with slot selection on the same source
