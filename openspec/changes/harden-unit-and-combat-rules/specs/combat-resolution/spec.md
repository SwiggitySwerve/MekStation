## MODIFIED Requirements

### Requirement: ProtoMech Combat Dispatch

A weapon hit on a target whose combat state is `proto` SHALL resolve through `emitProtoMechAttackHit` (`src/utils/gameplay/gameSessionProtoMechAttackResolution.ts:350–406`). The session and the simulation runner both reach it through `resolveNativeAttackHitEvents` (`src/utils/gameplay/nativeAttackHitEvents.ts:141–158`, `src/simulation/runner/SimulationRunner.nativeUnits.ts:148-165`) and SHALL pass the event log before the hit as `history`. An attack on a ProtoMech whose combat state fails `isSupportedProtoMechDamageState` (`src/utils/gameplay/protomech/structure.ts:64-87`) SHALL be refused before it spends ammunition or dice (`src/utils/gameplay/nativeDamageTarget.ts:16–22`).

The hit location SHALL come from one 2d6 table for every attack direction (`ProtoMek.java:685-735` at MegaMek `48fcb2f64`; owner `src/utils/gameplay/protomech/hitLocation.ts:33-106`): 2 Main Gun, 3 and 11 near miss, 4 Right Arm, 5 and 9 Legs, 6-8 Torso, 10 Left Arm, 12 Head. There is no through-armor critical. A quad's arm results SHALL hit Legs. A 2 on a ProtoMech without a main gun SHALL hit the Torso, which matches MegaMek's transfer from the absent Main Gun location (`ProtoMek.java:745-757,787`). A near miss SHALL deal no damage (`TWDamageManager.java:318-329`).

**Current limits.** ProtoMechs are outside skirmish (`src/types/unit/CombatUnitFamily.ts:4-8`), so only sessions built directly from `protoMechInit`, today tests and fixtures, reach this path. The `HIT_SPECIAL_PROTO` table and aimed shots are not used.

#### Scenario: Near miss

- **GIVEN** a weapon hit on a ProtoMech
- **WHEN** the location roll is 3 or 11
- **THEN** `AttackResolved` SHALL carry no location
- **AND** no damage, pilot or critical event SHALL follow

#### Scenario: Quad arm result

- **GIVEN** a quad ProtoMech
- **WHEN** the location roll is 4 or 10
- **THEN** the damage SHALL go to `Legs`

#### Scenario: Unsupported damage state is refused

- **GIVEN** a ProtoMech with a main gun but no Main Gun structure, or with `Front Legs` or `Rear Legs` keys
- **WHEN** an attack on it is declared
- **THEN** the session and runner SHALL record `AttackInvalid` with reason `InvalidTarget`
- **AND** neither SHALL declare the attack, spend ammunition or roll dice

### Requirement: ProtoMech Damage Chain

Damage SHALL reduce armor, then internal structure, at the hit location (`TWDamageManager.java:577-668`; owner `src/utils/gameplay/protomech/damage.ts:56-119`):

- Structure damage SHALL mark the location for one critical determination roll. Resolve it if the unit and pilot survive the immediate damage.
- Structure reaching 0 SHALL destroy the location and apply its remaining pilot damage. Subtract previous hits from the location's allowance of 1 for the Head, each arm and Legs, 3 for the Torso and 0 for the Main Gun (`ProtoMek.java:129`).
- Excess damage from the Head, arms, Legs or Main Gun SHALL transfer to the Torso (`ProtoMek.java:745-757`). A destroyed Torso SHALL end the damage chain. If the pilot survived the immediate wounds, the destruction cause SHALL be `damage`.
- A destroyed Head SHALL NOT destroy the ProtoMech.
- A hit on an already destroyed location SHALL transfer whole to the Torso with no critical roll.

For each location, apply the following steps when applicable, in order. Emit `DamageApplied`, `LocationDestroyed` and `PilotHit` before the critical roll. Emit `TransferDamage` after resolving the criticals (`src/utils/gameplay/gameSessionProtoMechAttackResolution.ts:406–485`). Live armor, structure, destroyed locations and pilot wounds SHALL be read from the reduced unit state. The `proto` envelope is only the initial seed (`src/utils/gameplay/protomech/state.ts:34-49`).

**Current limits.** Lethal pilot wounds or Torso loss stop the local chain before a further critical roll (`gameSessionProtoMechAttackResolution.ts:455–462`). MegaMek schedules a check on structure loss and calls its critical handler after processing destruction (`TWDamageManager.java:614–638,644–669,726–735,3148–3159`, `TWGameManager.java:22768–22770,23280–23290`). Destroying the Main Gun does not remove its weapon. EDP and other special armor, CASE and Enhanced Imaging are unrepresented.

#### Scenario: Arm overflow reaches the Torso

- **GIVEN** a biped ProtoMech whose Left Arm has 3 armor and 3 structure
- **WHEN** 15 damage hits the Left Arm
- **THEN** the Left Arm SHALL be destroyed and the pilot SHALL take 1 hit
- **AND** one critical roll SHALL be made on the Left Arm
- **AND** 9 damage SHALL transfer to the Torso

#### Scenario: Head loss does not destroy the ProtoMech

- **GIVEN** the pilot can survive one more hit and the Torso can absorb the transferred damage without being destroyed
- **WHEN** Head structure reaches 0
- **THEN** the pilot SHALL take 1 hit and the excess SHALL transfer to the Torso
- **AND** no `UnitDestroyed` event SHALL fire

#### Scenario: Torso destruction

- **GIVEN** a Torso that has already caused one pilot hit through a critical and a pilot who can survive two more hits
- **WHEN** a later hit reduces Torso structure to 0
- **THEN** the pilot SHALL take 2 more hits
- **AND** `UnitDestroyed` SHALL fire once with cause `damage`

#### Scenario: Main Gun hit

- **GIVEN** a Main Gun with 2 armor and 1 structure
- **WHEN** 5 damage hits it
- **THEN** the Main Gun SHALL be destroyed with no pilot hit
- **AND** one critical roll SHALL be made with no critical applied
- **AND** 2 damage SHALL transfer to the Torso

### Requirement: ProtoMech Critical Hit Table

A critical determination roll SHALL give no critical on 2-7, one on 8-9, two on 10-11 and three on 12 (`TWGameManager.java:23315-23341`; owner `src/utils/gameplay/protomech/criticalHits.ts:29-169`). The rules are:

- Slots: Head 2, each arm 2, Legs 3, Torso 3, Main Gun 0 (`ProtoMek.java:334-343`). Criticals SHALL stop when the location has no unhit slot.
- Effects (`TWGameManager.java:21128-21155`): the 2nd Head or arm critical destroys that location, the 3rd Legs critical destroys the Legs, and the 3rd Torso critical destroys the ProtoMech with cause `damage`, even when its pilot hit also kills the pilot.
- Pilot: the 2nd Head or arm critical, every Torso critical and the 3rd Legs critical SHALL hit the pilot once, only while the location has caused fewer than its possible pilot hits (`ProtoMek.java:251-258`, `TWGameManager.java:21346-21356`).
- Order: pilot damage from structure loss SHALL be applied before the location's critical roll.
- Carryover: criticals on a location SHALL be counted from the event history, so they carry across hits (`src/utils/gameplay/gameSessionProtoMechAttackResolution.ts:85–150`).
- Events: a Head critical SHALL emit `CriticalHitResolved` with `componentType: 'sensor'`, which folds into `componentDamage.sensorHits`. Its to-hit and range effects belong to `to-hit-resolution`. Other criticals SHALL use `componentType: 'proto_system'` with `componentName` `Arm`, `Leg` or `Torso`. Location loss SHALL use `LocationDestroyed`.

There is no equipment, engine or pilot-killed outcome, and no ProtoMech-specific destroyed or pilot-killed event.

**Current limits.** The reducer does not apply the following `proto_system` effects. These include leg-critical MP loss (`ProtoMek.java:288-296`), the to-hit penalty that arm criticals add to arm and main gun weapons (`Compute.java:2528-2547`), torso-weapon secondary criticals (`TWGameManager.java:21159`) and the TacOps advanced critical roll. Consciousness rolls run immediately through the shared pilot owner. MegaMek defers rolls outside the movement phase to the end of the phase (`CoreRulesPilot.java:142-151`).

#### Scenario: First Head critical

- **WHEN** a ProtoMech takes its first Head critical
- **THEN** a `sensor` critical SHALL be recorded
- **AND** the pilot SHALL take no hit

#### Scenario: Critical roll of 12 on an intact Head

- **WHEN** a Head critical roll totals 12
- **THEN** two criticals SHALL apply and the Head SHALL be destroyed
- **AND** the pilot SHALL take one hit and the ProtoMech SHALL survive

#### Scenario: Third Torso critical

- **GIVEN** two Torso criticals in the event history
- **WHEN** a third Torso critical applies
- **THEN** the ProtoMech SHALL be destroyed with cause `damage`

#### Scenario: Arm criticals carry across hits

- **GIVEN** one critical on the Right Arm from an earlier hit
- **WHEN** a later hit applies a second Right Arm critical
- **THEN** the Right Arm SHALL be destroyed and the pilot SHALL take one hit

### Requirement: Glider ProtoMech Fall Rule

A glider ProtoMech SHALL NOT make a fall roll or take fall damage when weapon damage exposes its structure. MegaMek `48fcb2f64` has no such rule. Its damage SHALL follow the same table and chain as other ProtoMechs.

The pinned glider rules are:

- a near miss adds a wing hit (`TWDamageManager.java:322-326`) that costs 1 MP (`ProtoMek.java:285-286`);
- Torso criticals cut glider MP (`ProtoMek.java:278-284`);
- an airborne glider makes a forced landing when its run MP falls below 4 (`TWGameManager.java:18348-18357`) or its crew becomes inactive (`TWGameManager.java:19091-19096`).

**Current limits.** The engine omits these glider rules. A glider near miss emits only a location-less `AttackResolved` and changes no state. `src/utils/gameplay/protomech/glider.ts` defines `GLIDER_FALL_TN = 7` at line 43. The legacy fall check has no production caller.

#### Scenario: Glider near miss

- **GIVEN** a glider ProtoMech
- **WHEN** the location roll is 3 or 11
- **THEN** only `AttackResolved` SHALL be emitted, with no location
- **AND** no critical or pilot dice SHALL be drawn

#### Scenario: Glider structure damage

- **GIVEN** an airborne glider ProtoMech
- **WHEN** weapon damage reaches its structure
- **THEN** the hit SHALL resolve through the ProtoMech damage chain
- **AND** no fall roll or fall damage SHALL follow

### Requirement: Indirect-Fire Dispatch

The combat resolver SHALL apply [the trajectory check](../indirect-fire-system/spec.md#requirement-indirect-fire-los-validation) to each selected mount before declaration. It SHALL record the basis and apply the penalty only for a permitted indirect attack. Ammunition selection does not change a mount's requested trajectory.

#### Scenario: A launcher can fire indirectly

- **GIVEN** a launcher on a blocked line with a valid spotter
- **WHEN** its mode is automatic or Indirect
- **THEN** the resolver SHALL apply the spotter's result before calculating the mount's target number

#### Scenario: Direct mode cannot borrow a spotter

- **GIVEN** attacker A has weapon W in `mode: 'Direct'`
- **AND** A has no line of sight to target hex H
- **WHEN** A declares an attack against H
- **THEN** W SHALL remain unavailable even if a friendly spotter sees H
- **AND** other eligible mounts SHALL retain their own trajectories and numbers

#### Scenario: LOS + Direct mode bypasses dispatch

- **GIVEN** attacker A has line of sight to target T
- **AND** weapon W is in `mode: 'Direct'`
- **WHEN** A declares an attack against T
- **THEN** the attack SHALL resolve directly without a spotter or indirect penalty
