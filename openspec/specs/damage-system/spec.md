# damage-system Specification

## Purpose

Defines damage types, hit locations, TAC, armor → structure → transfer → pilot damage, destruction cascades, damage and destruction events, and the expected-damage preview helpers.

## Requirements

### Requirement: Damage Types

The system SHALL classify damage as Standard, Cluster, Pulse, Streak, Explosive, Heat or Special, and resolution SHALL vary by type.

#### Scenario: Damage classification

- **WHEN** damage resolves
- **THEN** its type SHALL be one of the seven above and drive resolution

### Requirement: Hit Location Tables

The system SHALL use direction-based hit location tables (TechManual p.109), with the arc computed from attacker position and target facing, and SHALL roll with the injectable DiceRoller, never `Math.random()`.

#### Scenario: Front attack hit location (2d6)

- **WHEN** attacking from the front arc
- **THEN** 2=CT (TAC), 3-4=RA, 5=RL, 6=RT, 7=CT, 8=LT, 9=LL, 10-11=LA, 12=Head, with the arc computed, not hardcoded

#### Scenario: Injectable randomness for hit location

- **WHEN** a hit location is rolled
- **THEN** the injectable DiceRoller SHALL be used and `Math.random()` SHALL NOT

### Requirement: Through Armor Critical (TAC)

A hit-location roll of 2 SHALL trigger a TAC check at CT for front/rear attacks, LT for left and RT for right. The critical determination roll SHALL be made regardless of remaining armor, and any crits SHALL apply through critical-hit-resolution.

#### Scenario: TAC by attack direction

- **WHEN** the location roll is 2
- **THEN** TAC SHALL be at CT (front/rear), LT (left) or RT (right), rolled regardless of armor, with crits via critical-hit-resolution

### Requirement: Attack Direction Determination

Attack direction SHALL come from hex positions relative to the target's facing: 0, 1, 5 = Front; 2 = Right; 3 = Rear; 4 = Left.

#### Scenario: Direction calculation

- **WHEN** the attack arc is computed
- **THEN** relative direction 0/1/5 SHALL be Front, 2 Right, 3 Rear, 4 Left

### Requirement: Cluster Hit Table

Cluster damage SHALL use a single authoritative cluster table (see weapon-resolution-system) matching MegaMek canonical values, with hits varying by launcher size.

#### Scenario: Cluster hit determination with corrected values

- **WHEN** cluster weapons resolve
- **THEN** a 2d6 roll on the one canonical MegaMek-matching table SHALL set hits by launcher size

### Requirement: Damage Resolution

Damage SHALL hit armor first, then internal structure. Structure at 0 SHALL destroy the location, and excess SHALL transfer per the damage transfer diagram. Pilot damage SHALL be assessed for head hits and accumulated damage.

#### Scenario: Damage application with full transfer chain

- **WHEN** damage applies to a location
- **THEN** armor, then structure SHALL absorb it, 0 structure SHALL destroy the location, excess SHALL transfer, and pilot damage SHALL be assessed

### Requirement: Full Damage Transfer Chain

The pipeline SHALL be armor → structure → transfer → pilot damage. Arms and legs transfer to their side torso, and side torsos transfer to CT. CT destruction destroys the unit. Transferred damage SHALL hit the receiving location's armor first.

#### Scenario: Damage exceeds armor, transfers to structure

- **WHEN** 15 damage hits 10 armor / 8 structure
- **THEN** armor SHALL be 0 and structure 3

#### Scenario: Damage exceeds structure, transfers to adjacent location

- **WHEN** damage exceeds armor and structure
- **THEN** the location SHALL be destroyed and excess SHALL transfer: arm or leg → side torso, side torso → CT, and CT destruction destroys the unit

#### Scenario: Transfer damage applies to adjacent location armor first

- **WHEN** 20 damage transfers from a destroyed arm
- **THEN** it SHALL hit side torso armor, then its structure, then transfer to CT

### Requirement: Side Torso Destruction Cascades to Arm

A destroyed side torso SHALL destroy the arm on that side and all equipment in it.

#### Scenario: Left torso destroyed cascades to left arm

- **WHEN** the left torso's structure reaches 0
- **THEN** the left arm and all its equipment SHALL be destroyed

#### Scenario: Right torso destroyed cascades to right arm

- **WHEN** the right torso is destroyed
- **THEN** the right arm SHALL be destroyed

### Requirement: Head Damage Application

A standard weapon hit to the head SHALL apply its full damage to head armor, then structure. No head-specific cap SHALL discard damage before armor and structure resolve. Each cluster group SHALL hit the head independently.

#### Scenario: AC/20 hits head with standard rules

- **WHEN** a 20-damage standard hit strikes the head
- **THEN** all 20 SHALL apply to armor and structure, the head SHALL be destroyed if its structure is exhausted, and exactly one pilot wound SHALL apply

#### Scenario: Cluster weapons apply per-cluster head damage

- **WHEN** cluster groups hit the head
- **THEN** each group SHALL apply its full damage independently

### Requirement: 20+ Phase Damage Triggers PSR

A unit taking 20 or more total damage in one phase SHALL get a "20+ phase damage" PSR. `damageThisPhase` SHALL track the cumulative damage per phase.

#### Scenario: Accumulate 20+ damage triggers PSR

- **WHEN** a unit takes 22 damage in the weapon phase
- **THEN** a "20+ phase damage" PSR SHALL be queued, tracked by `damageThisPhase`

#### Scenario: Under 20 damage does not trigger PSR

- **WHEN** a unit takes 18 damage in the weapon phase
- **THEN** no 20+ damage PSR SHALL be triggered

### Requirement: Connect damage.ts to Game Engine

The game engine and simulation runner SHALL resolve weapon hits through `resolveDamage()` in `damage.ts`, not `applySimpleDamage()`. The returned `ILocationDamageResult` SHALL drive the `DamageApplied` events.

#### Scenario: Game engine uses resolveDamage()

- **WHEN** an engine weapon attack hits
- **THEN** `resolveDamage()` SHALL process it and its `ILocationDamageResult` SHALL produce `DamageApplied` events

#### Scenario: Simulation runner uses resolveDamage()

- **WHEN** a runner weapon attack hits
- **THEN** `resolveDamage()` SHALL be used instead of `applySimpleDamage()`

### Requirement: Pilot Damage from Head Hits

Head damage that reaches internal structure SHALL deal 1 pilot damage, require a consciousness check and emit `PilotHit`.

#### Scenario: Head structure damage causes pilot hit

- **WHEN** head damage penetrates armor to structure
- **THEN** the pilot SHALL take 1 damage, a consciousness check SHALL be required and `PilotHit` SHALL be emitted

### Requirement: Damage Value Flows From Weapon Catalog

Damage entering the pipeline SHALL be the fired weapon's `IWeaponData.damage`. No `damage: 5` placeholder SHALL remain in the production path outside explicit test fixtures.

#### Scenario: Attack event carries real damage

- **GIVEN** an AC/10 hit
- **THEN** 10 damage SHALL enter the pipeline

#### Scenario: Small Laser does 3 damage

- **GIVEN** a Small Laser hit
- **THEN** 3 damage SHALL enter the pipeline

#### Scenario: Test placeholder removed from production path

- **WHEN** the production attack path is searched for `damage: 5`
- **THEN** no occurrence SHALL remain outside test fixtures

### Requirement: Structured Damage Events For UI Feedback

The system SHALL emit `DamageApplied`, `CriticalHit`, `PilotHit` and `ConsciousnessRoll` events with enough detail for pip decay, crit bursts, log entries and wound flashes without further queries.

#### Scenario: DamageApplied carries location, amount, source, transfer chain

- **GIVEN** 8 damage to the Right Arm (5 armor, 3 structure)
- **THEN** `DamageApplied {targetId, location: "RA", armorDamage: 5, structureDamage: 3, sourceWeaponId, transferChain: []}` SHALL be appended

#### Scenario: Transfer chain populated for overflow damage

- **GIVEN** 15 damage to a destroyed Right Arm overflowing to the Right Torso
- **THEN** `transferChain` SHALL be `[{from: "RA", to: "RT", overflow: 15}]`

#### Scenario: CriticalHit event emitted on critical resolution

- **GIVEN** `resolveCriticalHit` destroys a Medium Laser
- **THEN** `CriticalHit {targetId, location, slotIndex, equipmentId, effect: "destroyed"}` SHALL be appended

#### Scenario: ConsciousnessRoll event emitted whenever a roll fires

- **GIVEN** a second pilot hit triggers a consciousness check
- **THEN** `ConsciousnessRoll {pilotId, wounds, targetNumber, roll, passed}` SHALL be appended, followed on failure by `PilotHit {pilotId, consciousnessState: "unconscious"}`

### Requirement: Damage Event Ordering and Batching

Damage events SHALL be emitted in canonical order: armor decay → structure damage → transfer → critical → pilot hit → consciousness roll, with strictly increasing `sequence`. All hits of one cluster attack SHALL share a `parentDeclarationId` for log grouping.

#### Scenario: Events ordered within one attack resolution

- **GIVEN** an attack that damages armor and structure, crits and hits the pilot via the head
- **THEN** events SHALL be `DamageApplied` (armor), `DamageApplied` (structure), `CriticalHit`, `PilotHit`, `ConsciousnessRoll` with strictly increasing `sequence`

#### Scenario: Cluster attacks batched under parent declaration

- **GIVEN** a cluster weapon scoring 4 hits
- **THEN** each `DamageApplied` SHALL share one `parentDeclarationId`, used by the UI to group log entries

### Requirement: Expected Damage Helper

`expectedDamage(weapon: IWeapon, hitProbability: number): number` SHALL return mean damage. Single-shot weapons give `p × damage`. Cluster weapons give `p × expectedClusterHits × damagePerMissile`. Streak weapons give `p × rack × damagePerMissile`. Zero probability, or a spent one-shot weapon, SHALL give 0.

#### Scenario: Single-shot weapon expected damage

- **GIVEN** a Medium Laser (5) at p = 0.72
- **THEN** the result SHALL be 3.6

#### Scenario: Cluster weapon expected damage

- **GIVEN** an LRM-10 at p = 0.5
- **THEN** the result SHALL be 3.07 ± 0.01 (0.5 × 6.14 × 1)

#### Scenario: Streak weapon all-or-nothing

- **GIVEN** a Streak SRM-4 (2 per missile) at p = 0.6
- **THEN** the result SHALL be 4.8

#### Scenario: Zero hit probability yields zero damage

- **GIVEN** p = 0
- **THEN** the result SHALL be 0

#### Scenario: One-shot weapon respects remaining shots

- **GIVEN** a one-shot SRM-2 that has fired, at p = 0.5
- **THEN** the result SHALL be 0

### Requirement: Damage Variance Helper

`damageVariance(weapon: IWeapon, hitProbability: number): number` SHALL return the standard deviation, not the variance. For single-shot weapons it is `sqrt(p × (1 − p)) × damage`, which is 0 at p = 0 or 1. For cluster weapons it SHALL combine the Bernoulli hit variance with the cluster-table variance, and SHALL exceed the non-cluster value for the same expected damage.

#### Scenario: Single-shot weapon stddev

- **GIVEN** a Medium Laser at p = 0.5
- **THEN** the result SHALL be 2.5

#### Scenario: Stddev clamps to zero at extreme probabilities

- **GIVEN** a Medium Laser at p = 1.0 or p = 0.0
- **THEN** the result SHALL be 0

#### Scenario: Cluster weapon stddev includes cluster distribution

- **GIVEN** an LRM-10 at p = 0.5
- **THEN** the result SHALL combine hit and cluster variance and exceed the non-cluster stddev for the same expected damage

### Requirement: Cluster Hit Table Expectations

`expectedClusterHits[rackSize]` SHALL be a module-level constant computed once as the dot product of the 2d6 probability mass and the cluster-table row, for rack sizes 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15 and 20.

#### Scenario: Expected hits for 10-missile rack

- **THEN** `expectedClusterHits[10]` SHALL be 6.14 ± 0.01

#### Scenario: Expected hits for 2-missile rack

- **THEN** `expectedClusterHits[2]` SHALL be 1.42 ± 0.01

#### Scenario: Constant cached after first access

- **WHEN** an index is read 1000 more times after the first
- **THEN** the computation SHALL have run exactly once

### Requirement: Destruction Events Carry UI Metadata

Destruction events SHALL carry presentation metadata. `UnitDestroyed.cause` SHALL be a closed snake_case set of seven values: `'damage' | 'ammo_explosion' | 'pilot_death' | 'engine_destroyed' | 'impossible_displacement' | 'ct_destroyed' | 'head_destroyed'`. The union SHALL be identical in `IUnitDestroyedPayload.cause` (`src/types/gameplay/GameSessionInterfaces.ts`), `destructionCause` (`src/types/gameplay/CombatInterfaces.ts`) and `cause` (`src/utils/gameplay/damage/types.ts`). When several conditions apply, exactly one cause SHALL be chosen, in this priority: `'pilot_death'` (6 wounds) > `'head_destroyed'` > `'ct_destroyed'` > `'engine_destroyed'` (3 engine crits) > `'ammo_explosion'` > `'impossible_displacement'` (blocked DFA displacement) > `'damage'`. The cause SHALL be auditable against prior events; for example, `'engine_destroyed'` needs three earlier `ComponentDestroyed { component: 'engine' }` events. Heat shutdown is a lifecycle state, not a cause. `'pilot-killed'` and `'crew-kia'` SHALL NOT be emitted.

#### Scenario: LocationDestroyed carries anchor location

- **WHEN** `LocationDestroyed` is emitted
- **THEN** it SHALL carry the location (RA, LT, etc.) and whether destruction was direct or by transfer

#### Scenario: CriticalHit carries slot identity

- **WHEN** a crit lands on an engine slot
- **THEN** `CriticalHit` SHALL carry the slot (e.g. `ENGINE`, `GYRO`, `COCKPIT`) and its location, so engine crits are distinguishable by slot

#### Scenario: UnitDestroyed carries cause

- **WHEN** `UnitDestroyed` is emitted
- **THEN** it SHALL carry one of the seven causes, which the UI uses to pick the debris variant

#### Scenario: UnitDestroyed cause taxonomy is mutually exclusive

- **GIVEN** several destruction conditions in one turn (e.g. pilot KIA and CT destroyed)
- **THEN** exactly one `UnitDestroyed` SHALL be emitted per destroyed unit per match, its single cause chosen by the priority order and auditable against prior events

#### Scenario: Pilot-Killed kebab variant is no longer emitted

- **GIVEN** a pilot-KIA destruction
- **THEN** `cause` MUST be `'pilot_death'`; `'pilot-killed'` MUST NOT be emitted and `'crew-kia'` MUST NOT be in the set

#### Scenario: Code-spec union is symmetric across type files

- **WHEN** the three type files are compared
- **THEN** each union MUST contain exactly the same seven values

### Requirement: Persistent Effect State Derivable From Snapshot

The unit projection SHALL expose destroyed locations and `engineCrits: 0 | 1 | 2 | 3`, so the UI can render smoke and flame intensity without replaying events.

#### Scenario: Projection exposes destroyed locations

- **GIVEN** a unit with destroyed locations
- **THEN** the projection SHALL list them and the UI SHALL render smoke for each without scanning events

#### Scenario: Projection exposes engine crit count

- **GIVEN** a unit with engine crits
- **THEN** the projection SHALL expose `engineCrits: 0 | 1 | 2 | 3` for flame intensity

### Requirement: DamageApplied Event Emission Contract

Every armor or structure change from a weapon attack, physical attack, mid-move terrain, ammo explosion or heat damage SHALL emit exactly one `damage_applied` event, after the change lands, never with stale values. Its fields:

- `unitId`
- `location`: a location enum such as `'center_torso'`
- `damage`: the amount at this location after partial-cover, hardening and similar adjustments, before transfer
- `armorRemaining`: armor after the hit
- `structureRemaining`: structure after the hit
- `locationDestroyed`: true when structure reached 0 in this event
- `sourceUnitId`: `null` for self or environment damage

#### Scenario: Damage event reports post-application armor and structure

- **GIVEN** 25 armor / 14 structure on center_torso and a 5-damage hit
- **THEN** `damage_applied` SHALL have `armorRemaining: 20` and `structureRemaining: 14`

#### Scenario: Self/environment damage carries sourceUnitId=null

- **GIVEN** heat-induced ammo-explosion damage
- **THEN** `damage_applied.sourceUnitId` SHALL be `null`

### Requirement: Transfer Damage and Location Destruction Event Contract

When damage exceeds a location's armor plus structure, the runner SHALL emit `location_destroyed`, then `transfer_damage {unitId, fromLocation, toLocation, damage}`, before applying the residual to the parent location. `transfer_damage` SHALL be emitted even when the residual is 0. `viaTransfer` SHALL be `false` for destruction by a direct hit and `true` for destruction by cascading residual damage.

#### Scenario: Direct-hit destruction emits viaTransfer=false

- **GIVEN** right_arm 5 armor / 3 structure and a 12-damage hit
- **THEN** events SHALL include `damage_applied` (right_arm, locationDestroyed=true), `location_destroyed` (right_arm, viaTransfer=false) and `transfer_damage` (right_arm → right_torso, damage=4)

#### Scenario: Cascade destruction emits viaTransfer=true on the parent

- **GIVEN** a destroyed right_arm, right_torso 5 armor / 3 structure, and 12 residual damage transferred
- **THEN** events SHALL include `damage_applied` (right_torso), `location_destroyed` (right_torso, viaTransfer=true) and `transfer_damage` (right_torso → center_torso, damage=4)

### Requirement: Shared Unit Destruction Cause Contract

UnitDestroyed producers, damage results and replay validation SHALL share one authoritative seven-value cause definition, without changing serialized behavior.

#### Scenario: Existing destruction cause round trip

- **WHEN** a public UnitDestroyed payload carries any of the seven causes
- **THEN** baseline v1 replay SHALL preserve it exactly

#### Scenario: Separate vehicle taxonomy

- **WHEN** a vehicle-only cause is translated to UnitDestroyed
- **THEN** the existing mapping SHALL be unchanged, and replay SHALL reject vehicle-only causes in the public payload

#### Scenario: Fog of war

- **WHEN** a redacted UnitDestroyed payload carries only unitId
- **THEN** replay SHALL accept it
