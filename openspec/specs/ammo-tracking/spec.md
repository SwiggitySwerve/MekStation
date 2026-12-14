# ammo-tracking Specification

## Purpose

Defines per-bin ammunition state: initialization from construction data, consumption per firing, out-of-ammo prevention, bin destruction, `AmmoConsumed` events, immutable updates, energy-weapon bypass, cluster salvo consumption and the `AttackResolved` bin reference.

## Requirements

### Requirement: Per-Bin Ammo State

Ammo SHALL be tracked per bin, one bin per ton, each with binId, weaponType, location, remainingRounds, maxRounds and isExplosive. Bins SHALL initialize from construction data with `remainingRounds = maxRounds` and location matching the critical slot.

#### Scenario: Ammo bin state structure

- **WHEN** a unit's ammo state initializes
- **THEN** each bin SHALL have binId, weaponType, location, remainingRounds, maxRounds, isExplosive, and each ton of a type SHALL be a separate bin

#### Scenario: Initialize ammo from construction data

- **WHEN** a game starts
- **THEN** bins SHALL come from construction data, full, at their critical slot locations

### Requirement: Ammo Consumption Per Firing

Each standard firing SHALL consume one round (one salvo for a cluster weapon), drawing from the first non-empty matching bin and moving to the next when it empties.

#### Scenario: Single-shot weapon firing

- **WHEN** an AC/10 fires
- **THEN** a matching bin's remainingRounds SHALL drop by 1

#### Scenario: Cluster weapon firing

- **WHEN** an LRM-20 fires
- **THEN** 1 round (salvo) SHALL be consumed from a matching bin

#### Scenario: Multiple bins of same type

- **WHEN** several matching bins exist
- **THEN** the first non-empty bin SHALL be used, then the next once it is depleted

### Requirement: Prevent Firing Without Ammo

A weapon whose matching bins are all at 0 SHALL NOT fire and SHALL be excluded from weapon selection. Energy weapons (laser, PPC, flamer) SHALL need no ammo check.

#### Scenario: Weapon cannot fire with 0 ammo

- **WHEN** all bins for a weapon type have 0 rounds
- **THEN** the weapon SHALL NOT fire and SHALL be excluded from selection

#### Scenario: Energy weapons unaffected by ammo

- **WHEN** an energy weapon is selected
- **THEN** no ammo check SHALL apply and it SHALL always be permitted

### Requirement: Ammo Bin Destruction Tracking

A bin destroyed by critical hit or explosion SHALL be marked destroyed with remainingRounds 0 and excluded from consumption; a crit SHALL trigger an explosion via ammo-explosion-system.

#### Scenario: Ammo bin destroyed by critical hit

- **WHEN** a bin is crit
- **THEN** remainingRounds SHALL be 0, it SHALL be destroyed, and an explosion SHALL trigger (ammo-explosion-system)

#### Scenario: Destroyed bin excluded from consumption

- **WHEN** a bin is destroyed
- **THEN** it SHALL NOT be consumed and weapons SHALL draw from remaining functional bins

### Requirement: Ammo Event Tracking

Ammo use SHALL emit `AmmoConsumed` with binId, weaponId, roundsConsumed and remainingRounds.

#### Scenario: AmmoConsumed event emitted

- **WHEN** a weapon consumes ammo
- **THEN** `AmmoConsumed` SHALL include binId, weaponId, roundsConsumed, remainingRounds

### Requirement: Ammo State Immutability

Ammo state SHALL change only through the event-sourced reducer, producing new records without mutating the old.

#### Scenario: Ammo state updated via events

- **WHEN** ammo is consumed
- **THEN** the reducer SHALL apply `AmmoConsumed` to produce a new state and the original SHALL NOT be mutated

### Requirement: Ammo Bins Initialized From Construction Data

At session start the system SHALL create one `IAmmoBin` per ammo ton, each with `remainingRounds = maxRounds` for its weapon type.

#### Scenario: Two tons of AC/10 ammo produces two bins

- **WHEN** a session is created for a mech with 2 tons of AC/10 ammo
- **THEN** `ammoBins` SHALL hold exactly two bins with `weaponType = 'AC10'`, `remainingRounds = 10`, `maxRounds = 10`

#### Scenario: Explosive flag propagates from construction

- **WHEN** a session is created for a mech with an AC/20 ammo ton
- **THEN** that bin SHALL have `isExplosive = true`

### Requirement: Ammo Consumption Wired Into Firing

Every ammo-consuming firing SHALL decrement a matching bin and emit `AmmoConsumed`. With no matching non-empty bin the attack SHALL be invalid, resolving no damage or heat.

#### Scenario: Firing consumes 1 round from matching bin

- **WHEN** an AC/10 fires from a 10-round bin
- **THEN** the bin SHALL drop to 9 and `AmmoConsumed` SHALL carry `binId`, `weaponId`, `remainingRounds = 9`

#### Scenario: Firing with empty bin is invalid

- **WHEN** an AC/10 fires with all bins at 0
- **THEN** `AttackInvalid { reason: 'OutOfAmmo' }` SHALL emit
- **AND** no damage, no heat for this weapon, no `AmmoConsumed` and no `AttackResolved` SHALL result

#### Scenario: Multi-bin selection consumes first non-empty

- **WHEN** an AC/10 fires with the first bin empty and the second full
- **THEN** the second bin SHALL decrement

#### Scenario: Bin selection is deterministic

- **GIVEN** three AC/10 bins and a seeded random source
- **WHEN** the AC/10 fires twice, then a third time after replay from the event log
- **THEN** replay SHALL consume the same bins in the same order

### Requirement: Energy Weapons Bypass Ammo

Energy weapons (lasers, PPCs, flamers) SHALL NOT consume ammo, touch any bin or emit `AmmoConsumed`.

#### Scenario: Medium Laser fires without touching bins

- **WHEN** a Medium Laser fires
- **THEN** no `remainingRounds` SHALL change and no `AmmoConsumed` SHALL emit

#### Scenario: Mixed-load unit fires mixed weapons

- **WHEN** a PPC and an AC/10 fire in the same turn
- **THEN** exactly one `AmmoConsumed` (AC/10) SHALL emit and the PPC SHALL change no bin

### Requirement: Cluster Weapons Consume One Salvo Per Firing

Cluster weapons (LRMs, SRMs, MRMs, streaks) SHALL decrement their bin by exactly 1 salvo per firing regardless of missiles produced.

#### Scenario: LRM-20 decrements by 1 per firing

- **WHEN** an LRM-20 fires from a full bin (6 salvos)
- **THEN** the bin SHALL drop by 1 to 5, not by 20

### Requirement: Attack Resolved Payload Carries Bin Reference

`AttackResolved` SHALL include `ammoBinId: string | null`: null for energy weapons, otherwise the consumed bin's id.

#### Scenario: Energy weapon payload has null ammoBinId

- **WHEN** a PPC hit emits `AttackResolved`
- **THEN** `payload.ammoBinId` SHALL be `null`

#### Scenario: AC/10 payload has the consumed bin id

- **WHEN** an AC/10 hit drawing from `bin-abc123` emits `AttackResolved`
- **THEN** `payload.ammoBinId` SHALL be `'bin-abc123'`
