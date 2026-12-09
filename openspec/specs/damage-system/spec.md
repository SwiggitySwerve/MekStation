# damage-system Specification

## Purpose

Defines Damage System requirements for Damage Types, Hit Location Tables, Through Armor Critical (TAC), and Attack Direction Determination, preserving the source-of-truth scope introduced by archived change implement-phase4-validation.
## Requirements
### Requirement: Damage Types

The system SHALL support multiple damage types.

#### Scenario: Damage classification

- **WHEN** resolving damage
- **THEN** damage type SHALL be Standard, Cluster, Pulse, Streak, Explosive, Heat, or Special
- **AND** damage resolution SHALL vary by type

### Requirement: Hit Location Tables

The system SHALL support direction-based hit location tables per TechManual p.109.

#### Scenario: Front attack hit location (2d6)

- **WHEN** attacking from front arc
- **THEN** roll 2=CT(TAC), 3-4=RA, 5=RL, 6=RT, 7=CT, 8=LT, 9=LL, 10-11=LA, 12=Head
- **AND** the arc SHALL be computed from attacker position and target facing (not hardcoded)

#### Scenario: Injectable randomness for hit location

- **WHEN** determining hit location
- **THEN** the hit location roll SHALL use the injectable DiceRoller
- **AND** `Math.random()` SHALL NOT be used

### Requirement: Through Armor Critical (TAC)

Roll of 2 on hit location SHALL trigger TAC check.

#### Scenario: TAC by attack direction

- **WHEN** hit location roll is 2
- **THEN** Front/Rear attack TAC location SHALL be CT
- **AND** Left side attack TAC location SHALL be LT
- **AND** Right side attack TAC location SHALL be RT
- **AND** a critical hit determination roll SHALL be made regardless of remaining armor
- **AND** if the roll indicates critical hits, they SHALL be applied via the critical-hit-resolution system

### Requirement: Attack Direction Determination

The system SHALL determine attack direction from hex positions.

#### Scenario: Direction calculation

- **WHEN** calculating attack arc
- **THEN** relative direction from target's facing SHALL determine table
- **AND** 0,1,5 = Front, 2 = Right, 3 = Rear, 4 = Left

### Requirement: Cluster Hit Table

The system SHALL support cluster damage resolution per TechManual.

#### Scenario: Cluster hit determination with corrected values

- **WHEN** resolving cluster weapons (LRMs, SRMs, etc.)
- **THEN** 2d6 roll against cluster table determines hits
- **AND** hits SHALL vary by launcher size (2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20)
- **AND** cluster table values SHALL match MegaMek canonical values
- **AND** there SHALL be a single authoritative cluster table (no duplicates)

### Requirement: Damage Resolution

Damage SHALL be resolved against armor then structure.

#### Scenario: Damage application with full transfer chain

- **WHEN** applying damage to a location
- **THEN** armor SHALL absorb damage first
- **AND** excess damage SHALL transfer to internal structure
- **AND** if internal structure is reduced to 0, the location SHALL be destroyed
- **AND** excess damage beyond structure SHALL transfer to the adjacent location per the damage transfer diagram
- **AND** pilot damage SHALL be assessed for head hits and accumulated damage

### Requirement: Full Damage Transfer Chain

The damage system SHALL implement the complete armor → internal structure → transfer → pilot damage pipeline.

#### Scenario: Damage exceeds armor, transfers to structure

- **WHEN** 15 points of damage are applied to a location with 10 armor and 8 structure
- **THEN** armor SHALL be reduced to 0
- **AND** 5 remaining damage SHALL be applied to internal structure
- **AND** internal structure SHALL be reduced to 3

#### Scenario: Damage exceeds structure, transfers to adjacent location

- **WHEN** damage exceeds both armor and internal structure at a location
- **THEN** the location SHALL be destroyed
- **AND** excess damage SHALL transfer to the adjacent location per the transfer diagram:
  - Arms transfer to their respective side torso
  - Legs transfer to their respective side torso
  - Side torsos transfer to center torso
  - Center torso destruction destroys the unit

#### Scenario: Transfer damage applies to adjacent location armor first

- **WHEN** 20 points of damage transfer from a destroyed arm to the side torso
- **THEN** damage SHALL apply to the side torso's remaining armor first
- **AND** excess SHALL apply to side torso structure
- **AND** further excess SHALL transfer to center torso

### Requirement: Side Torso Destruction Cascades to Arm

When a side torso is destroyed, the arm on that side SHALL also be destroyed.

#### Scenario: Left torso destroyed cascades to left arm

- **WHEN** the left torso is destroyed (structure reduced to 0)
- **THEN** the left arm SHALL also be destroyed
- **AND** all equipment in the left arm SHALL be marked as destroyed

#### Scenario: Right torso destroyed cascades to right arm

- **WHEN** the right torso is destroyed
- **THEN** the right arm SHALL also be destroyed

### Requirement: Head Damage Application

A single standard weapon hit to the head SHALL apply full damage to head armor and then head internal structure. The head's internal structure value SHALL limit how much structure can be lost, but excess weapon damage SHALL NOT be discarded by a head-specific cap before armor and structure are resolved.

#### Scenario: AC/20 hits head with standard rules

- **WHEN** a standard weapon dealing 20 damage hits the head
- **THEN** the full 20 damage SHALL be applied to head armor and internal structure
- **AND** the head SHALL be destroyed if the hit exhausts its internal structure
- **AND** the head hit SHALL apply exactly one pilot wound

#### Scenario: Cluster weapons apply per-cluster head damage

- **WHEN** cluster weapon damage hits the head (each cluster is a separate group)
- **THEN** each cluster group SHALL apply its full damage to the head independently

### Requirement: 20+ Phase Damage Triggers PSR

When a unit takes 20 or more total damage in a single phase, a piloting skill roll SHALL be triggered.

#### Scenario: Accumulate 20+ damage triggers PSR

- **WHEN** a unit takes 22 points of total damage during the weapon attack phase
- **THEN** a PSR SHALL be queued with the trigger "20+ phase damage"
- **AND** the damageThisPhase counter SHALL track cumulative damage per phase

#### Scenario: Under 20 damage does not trigger PSR

- **WHEN** a unit takes 18 points of total damage during the weapon attack phase
- **THEN** no 20+ damage PSR SHALL be triggered

### Requirement: Connect damage.ts to Game Engine

The existing `damage.ts` `resolveDamage()` pipeline SHALL be connected to the game engine's attack resolution, replacing the current simplified damage application.

#### Scenario: Game engine uses resolveDamage()

- **WHEN** a weapon attack hits in the game engine
- **THEN** `resolveDamage()` from `damage.ts` SHALL be called to process the damage
- **AND** the returned `ILocationDamageResult` SHALL be used to emit `DamageApplied` events

#### Scenario: Simulation runner uses resolveDamage()

- **WHEN** a weapon attack hits in the simulation runner
- **THEN** `resolveDamage()` SHALL be used instead of `applySimpleDamage()`

### Requirement: Pilot Damage from Head Hits

When the head location takes damage that reaches internal structure, the pilot SHALL take 1 point of damage.

#### Scenario: Head structure damage causes pilot hit

- **WHEN** damage to the head location penetrates armor and reaches internal structure
- **THEN** the pilot SHALL take 1 point of damage
- **AND** a consciousness check SHALL be required
- **AND** a PilotHit event SHALL be emitted

### Requirement: Damage Value Flows From Weapon Catalog

The damage applied by the damage pipeline SHALL be the value sourced from the fired weapon's `IWeaponData.damage` field, not a placeholder constant.

#### Scenario: Attack event carries real damage

- **GIVEN** an AC/10 fires and hits
- **WHEN** the damage pipeline receives the hit
- **THEN** the damage amount entering the pipeline SHALL be 10

#### Scenario: Small Laser does 3 damage

- **GIVEN** a Small Laser fires and hits
- **WHEN** the damage pipeline receives the hit
- **THEN** the damage amount entering the pipeline SHALL be 3

#### Scenario: Test placeholder removed from production path

- **GIVEN** the production attack-resolution code path
- **WHEN** the path is statically searched for `damage: 5`
- **THEN** no occurrences SHALL remain outside of explicit test fixtures

### Requirement: Structured Damage Events For UI Feedback

The damage system SHALL emit structured `DamageApplied`, `CriticalHit`,
`PilotHit`, and `ConsciousnessRoll` events containing enough detail for
the UI to render pip decay, crit bursts, log entries, and pilot wound
flashes without additional queries.

#### Scenario: DamageApplied carries location, amount, source, transfer chain

- **GIVEN** a weapon attack that hits the Right Arm for 8 damage (5
  absorbed by armor, 3 transferred to structure)
- **WHEN** the damage pipeline resolves
- **THEN** a `DamageApplied` event SHALL be appended containing
  `{targetId, location: "RA", armorDamage: 5, structureDamage: 3,
sourceWeaponId, transferChain: []}`

#### Scenario: Transfer chain populated for overflow damage

- **GIVEN** 15 damage applied to a destroyed Right Arm (0 armor, 0
  structure), overflow transferring to Right Torso
- **WHEN** the damage pipeline resolves
- **THEN** a `DamageApplied` event SHALL be appended whose
  `transferChain` contains `[{from: "RA", to: "RT", overflow: 15}]`

#### Scenario: CriticalHit event emitted on critical resolution

- **GIVEN** a `resolveCriticalHit` call that destroys a Medium Laser
- **WHEN** the critical is applied
- **THEN** a `CriticalHit` event SHALL be appended with
  `{targetId, location, slotIndex, equipmentId, effect: "destroyed"}`

#### Scenario: ConsciousnessRoll event emitted whenever a roll fires

- **GIVEN** a pilot with 1 hit receives a second pilot hit that triggers
  a consciousness check
- **WHEN** the check runs
- **THEN** a `ConsciousnessRoll` event SHALL be appended with
  `{pilotId, wounds, targetNumber, roll, passed}`
- **AND** if `passed = false`, a `PilotHit` event SHALL follow with
  `{pilotId, consciousnessState: "unconscious"}`

### Requirement: Damage Event Ordering and Batching

The damage system SHALL emit damage events in canonical order so the UI
can animate them sequentially: armor decay → structure damage → transfer
→ critical → pilot hit → consciousness roll.

#### Scenario: Events ordered within one attack resolution

- **GIVEN** an attack that damages armor, transfers into structure,
  triggers a crit, and causes a pilot hit via head damage
- **WHEN** the attack resolves
- **THEN** events SHALL be appended in the order `DamageApplied`
  (armor portion), `DamageApplied` (structure portion), `CriticalHit`,
  `PilotHit`, `ConsciousnessRoll`
- **AND** each event's `sequence` SHALL be strictly increasing

#### Scenario: Cluster attacks batched under parent declaration

- **GIVEN** a cluster weapon that produces 4 hits
- **WHEN** each hit resolves
- **THEN** each `DamageApplied` event SHALL reference the same
  `parentDeclarationId`
- **AND** the UI SHALL use that id to group entries in the event log

### Requirement: Expected Damage Helper

The damage system SHALL expose `expectedDamage(weapon: IWeapon,
hitProbability: number): number` that returns the statistical mean
damage for a weapon given its hit probability, with cluster weapons
integrating the cluster hit table expectation.

#### Scenario: Single-shot weapon expected damage

- **GIVEN** a Medium Laser (single-shot, 5 damage) and
  `hitProbability = 0.72`
- **WHEN** `expectedDamage(weapon, 0.72)` is called
- **THEN** the result SHALL equal 3.6 (= 0.72 × 5)

#### Scenario: Cluster weapon expected damage

- **GIVEN** an LRM-10 (1 damage per missile, 10-rack) and
  `hitProbability = 0.5`
- **WHEN** `expectedDamage(weapon, 0.5)` is called
- **THEN** the result SHALL equal 3.07 (= 0.5 × 6.14 × 1) within ±0.01
- **AND** the expected cluster hits SHALL be 6.14 (standard 10-rack
  cluster table expectation)

#### Scenario: Streak weapon all-or-nothing

- **GIVEN** a Streak SRM-4 (2 damage per missile, 4-rack) and
  `hitProbability = 0.6`
- **WHEN** `expectedDamage(weapon, 0.6)` is called
- **THEN** the result SHALL equal 4.8 (= 0.6 × 4 × 2, Streak fires all
  missiles on a successful lock-on)

#### Scenario: Zero hit probability yields zero damage

- **GIVEN** any weapon with `hitProbability = 0`
- **WHEN** `expectedDamage(weapon, 0)` is called
- **THEN** the result SHALL equal 0

#### Scenario: One-shot weapon respects remaining shots

- **GIVEN** a one-shot SRM-2 launcher that has already fired
- **WHEN** `expectedDamage(weapon, 0.5)` is called
- **THEN** the result SHALL equal 0 (no remaining shots)

### Requirement: Damage Variance Helper

The damage system SHALL expose `damageVariance(weapon: IWeapon,
hitProbability: number): number` that returns the standard deviation
(not raw variance) of damage so that the UI can display `±stddev`
directly without additional math.

#### Scenario: Single-shot weapon stddev

- **GIVEN** a Medium Laser (5 damage) with `hitProbability = 0.5`
- **WHEN** `damageVariance(weapon, 0.5)` is called
- **THEN** the result SHALL equal 2.5 (= sqrt(0.5 × 0.5) × 5)

#### Scenario: Stddev clamps to zero at extreme probabilities

- **GIVEN** a Medium Laser with `hitProbability = 1.0`
- **WHEN** `damageVariance(weapon, 1.0)` is called
- **THEN** the result SHALL equal 0 (certain hit, no variance)

- **GIVEN** the same weapon with `hitProbability = 0.0`
- **WHEN** `damageVariance(weapon, 0.0)` is called
- **THEN** the result SHALL equal 0 (certain miss, no variance)

#### Scenario: Cluster weapon stddev includes cluster distribution

- **GIVEN** an LRM-10 with `hitProbability = 0.5`
- **WHEN** `damageVariance(weapon, 0.5)` is called
- **THEN** the result SHALL combine the Bernoulli hit variance with
  the cluster table variance (formula documented in implementation)
- **AND** the result SHALL be strictly greater than the non-cluster
  variance for the same expected damage

### Requirement: Cluster Hit Table Expectations

The damage system SHALL pre-compute and cache
`expectedClusterHits[rackSize]` for each cluster rack size (2, 3, 4, 5,
6, 7, 8, 9, 10, 12, 15, 20) as the dot product of the 2d6 probability
mass and the cluster table row, avoiding re-computation during UI
interaction.

#### Scenario: Expected hits for 10-missile rack

- **GIVEN** the standard TechManual cluster table
- **WHEN** `expectedClusterHits[10]` is read
- **THEN** the result SHALL equal 6.14 within ±0.01

#### Scenario: Expected hits for 2-missile rack

- **GIVEN** the standard TechManual cluster table
- **WHEN** `expectedClusterHits[2]` is read
- **THEN** the result SHALL equal 1.42 within ±0.01

#### Scenario: Constant cached after first access

- **GIVEN** `expectedClusterHits` has been accessed once
- **WHEN** the same index is accessed 1000 more times
- **THEN** the underlying computation SHALL run exactly once (cached
  module-level constant)

### Requirement: Destruction Events Carry UI Metadata

Damage-related events SHALL carry enough metadata for the UI to render
presentation-layer effects without recomputing state. The `UnitDestroyed.cause` field SHALL be a closed snake_case enum aligned with the live TypeScript codebase (rather than the prior kebab-case spec value), so that `IUnitDestroyedPayload.cause` at `src/types/gameplay/GameSessionInterfaces.ts` and the union at `src/types/gameplay/CombatInterfaces.ts` remain a single source of truth.

#### Scenario: LocationDestroyed carries anchor location

- **GIVEN** a location is destroyed
- **WHEN** the `LocationDestroyed` event is emitted
- **THEN** the payload SHALL contain the location identifier (RA, LT,
  etc.)
- **AND** the payload SHALL indicate whether destruction was direct or
  via transfer from an adjacent location

#### Scenario: CriticalHit carries slot identity

- **GIVEN** a critical hit lands on an engine slot
- **WHEN** the `CriticalHit` event is emitted
- **THEN** the payload SHALL contain the slot identifier (e.g.,
  `ENGINE`, `GYRO`, `COCKPIT`)
- **AND** the payload SHALL contain which location the slot was in
- **AND** engine crits SHALL be distinguishable from other crits by
  slot value

#### Scenario: UnitDestroyed carries cause

- **GIVEN** a unit is destroyed
- **WHEN** the `UnitDestroyed` event is emitted
- **THEN** the payload SHALL contain `cause: 'damage' | 'ammo_explosion' | 'pilot_death' | 'engine_destroyed' | 'impossible_displacement' | 'ct_destroyed' | 'head_destroyed'`
- **AND** the UI SHALL use `cause` to choose the appropriate debris
  variant

#### Scenario: UnitDestroyed cause taxonomy is mutually exclusive

- **GIVEN** a unit is destroyed in a single turn
- **WHEN** multiple destruction conditions could apply (e.g., pilot KIA AND CT destroyed in the same turn)
- **THEN** the engine SHALL pick exactly ONE `cause` value following the canonical priority order: `'pilot_death'` (pilot wounds reach 6) > `'head_destroyed'` (head location destroyed) > `'ct_destroyed'` (CT destroyed) > `'engine_destroyed'` (3 engine crits) > `'ammo_explosion'` (ammo bin cooked off) > `'impossible_displacement'` (blocked DFA displacement destruction) > `'damage'` (generic catch-all)
- **AND** exactly one `UnitDestroyed` event SHALL emit per destroyed unit per match
- **AND** the chosen `cause` SHALL be auditable against the prior event chain (e.g., `cause: 'engine_destroyed'` requires three preceding `ComponentDestroyed { component: 'engine' }` events on that unit)
- **AND** heat shutdown SHALL remain a lifecycle state reported by heat/shutdown events rather than a `UnitDestroyed` cause

#### Scenario: Pilot-Killed kebab variant is no longer emitted

- **GIVEN** a unit is destroyed by pilot KIA
- **WHEN** the engine emits `UnitDestroyed`
- **THEN** the payload `cause` MUST be `'pilot_death'` (snake_case)
- **AND** the prior kebab-case value `'pilot-killed'` MUST NOT be emitted by any code path
- **AND** the prior spec-only value `'crew-kia'` MUST NOT appear in the closed set (no live code consumer ever existed)

#### Scenario: Code-spec union is symmetric across type files

- **GIVEN** the closed-set union for `UnitDestroyed.cause`
- **WHEN** a contributor reads `src/types/gameplay/GameSessionInterfaces.ts` (the `IUnitDestroyedPayload.cause` field)
- **AND** also reads `src/types/gameplay/CombatInterfaces.ts` (the `destructionCause` field)
- **AND** also reads `src/utils/gameplay/damage/types.ts` (the `cause` field)
- **THEN** all three union literal types MUST contain exactly the same 7 values listed above
- **AND** no file MUST contain extra or missing values relative to the others

### Requirement: Persistent Effect State Derivable From Snapshot

The current unit state projection SHALL expose enough information for
the UI to derive persistent effects (smoke, fire) without replaying
the event log.

#### Scenario: Projection exposes destroyed locations

- **GIVEN** a unit with multiple destroyed locations
- **WHEN** the UI queries the unit projection
- **THEN** the projection SHALL list destroyed locations explicitly
- **AND** the UI SHALL render smoke for each without scanning events

#### Scenario: Projection exposes engine crit count

- **GIVEN** a unit with engine crits
- **WHEN** the UI queries the unit projection
- **THEN** the projection SHALL expose `engineCrits: 0 | 1 | 2 | 3`
- **AND** the UI SHALL pick flame intensity from that count

### Requirement: DamageApplied Event Emission Contract

Every armor or structure mutation that occurs during weapon-attack, physical-attack, mid-move terrain, ammo-explosion, or heat-damage resolution SHALL produce exactly one `damage_applied` event with the post-mutation `armorRemaining` and `structureRemaining` values populated. The event payload SHALL include:

- `unitId` — the unit that took damage
- `location` — the location enum value (e.g. `'center_torso'`, `'right_leg'`)
- `damage` — the amount of damage applied at this location (after partial-cover / hardening / etc. adjustments, before any transfer)
- `armorRemaining` — armor remaining at the location AFTER application (may be 0)
- `structureRemaining` — structure remaining at the location AFTER application (may be 0)
- `locationDestroyed` — `true` if the structure dropped to 0 in this event
- `sourceUnitId` — the unit that caused the damage (`null` for self/environment damage)

The runner SHALL NOT emit `damage_applied` events with stale armor/structure values; the event SHALL be emitted AFTER the mutation lands so consumers can replay the unit's HP curve directly from the event log.

#### Scenario: Damage event reports post-application armor and structure

- **GIVEN** a unit with 25 armor / 14 structure on the center_torso
- **AND** an incoming hit of 5 damage to the center_torso
- **WHEN** the damage is applied
- **THEN** the emitted `damage_applied` event SHALL have `armorRemaining: 20` and `structureRemaining: 14`

#### Scenario: Self/environment damage carries sourceUnitId=null

- **GIVEN** a heat-induced ammo-explosion damage event
- **WHEN** the damage is applied via the ammo-explosion side-effect chain
- **THEN** the emitted `damage_applied.sourceUnitId` SHALL be `null`

### Requirement: Transfer Damage and Location Destruction Event Contract

When damage exceeds a location's combined armor + structure, the runner SHALL emit a `location_destroyed` event followed by a `transfer_damage` event before applying the residual damage to the parent location. The `location_destroyed.viaTransfer` flag distinguishes:

- `viaTransfer: false` — the location was destroyed by the original directly-incoming hit
- `viaTransfer: true` — the location was destroyed by residual damage cascading from a child location

The runner SHALL emit `transfer_damage` with `unitId`, `fromLocation`, `toLocation`, and `damage` (residual amount), even if the residual is 0 (so consumers can audit cascade termination).

#### Scenario: Direct-hit destruction emits viaTransfer=false

- **GIVEN** a unit with 5 armor / 3 structure on the right_arm
- **AND** an incoming hit of 12 damage to the right_arm
- **WHEN** the damage is applied
- **THEN** the events SHALL include `damage_applied` (right_arm, locationDestroyed=true), `location_destroyed` (right_arm, viaTransfer=false), `transfer_damage` (right_arm → right_torso, damage=4)

#### Scenario: Cascade destruction emits viaTransfer=true on the parent

- **GIVEN** a unit with 0 armor / 0 structure on the right_arm (already destroyed)
- **AND** 5 armor / 3 structure remaining on the right_torso
- **AND** an incoming residual transfer of 12 damage from the right_arm
- **WHEN** the cascade resolves
- **THEN** the events SHALL include `damage_applied` (right_torso), `location_destroyed` (right_torso, viaTransfer=true), `transfer_damage` (right_torso → center_torso, damage=4)

### Requirement: Shared Unit Destruction Cause Contract

UnitDestroyed producers, damage results, and replay validation SHALL use one authoritative seven-value cause definition without changing serialized behavior.

#### Scenario: Existing destruction cause round trip

- **WHEN** a public UnitDestroyed payload contains damage, ammo_explosion, pilot_death, engine_destroyed, impossible_displacement, ct_destroyed, or head_destroyed
- **THEN** baseline v1 replay SHALL preserve the payload exactly

#### Scenario: Separate vehicle taxonomy

- **WHEN** a vehicle-only cause is translated to UnitDestroyed
- **THEN** the existing mapping SHALL remain unchanged
- **AND** replay SHALL reject vehicle-only causes in the public UnitDestroyed payload

#### Scenario: Fog of war

- **WHEN** a redacted UnitDestroyed payload contains only unitId
- **THEN** replay SHALL continue to accept that payload
