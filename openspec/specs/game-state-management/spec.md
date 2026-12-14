# Game State Management Specification

## Purpose

Event-sourced state derivation for gameplay. `deriveState` starts from an empty state and folds ordered, immutable game-event-system events through `applyEvent`, a pure reducer with per-type handlers, so any history reconstructs deterministically for replay, debugging and multiplayer sync. State covers unit combat data (position, facing, armor, structure, heat, ammo, pilot, components, prone/shutdown, pending PSRs, lock state, per-type combat envelopes) and game data (status Setup/Active/Completed, turn, phase, initiative, activation index, victory).

## Requirements

### Requirement: Initial Game State Creation

`createInitialGameState(gameId)` SHALL return defaults for every field.

#### Scenario: Create empty game state

- **WHEN** `createInitialGameState("game-001")` is called
- **THEN** gameId="game-001", status=GameStatus.Setup, turn=0, phase=GamePhase.Initiative, activationIndex=0, units={} and turnEvents=[]

### Requirement: Initial Unit State Creation

`createInitialUnitState(unit, startPosition, startFacing?)` SHALL return a unit at full health with zero heat and no damage.

#### Scenario: Create initial unit state with defaults

- **GIVEN** unit id="mech-1", side=GameSide.Player, startPosition={q: 0, r: 5}
- **THEN** the state SHALL have id="mech-1", side=Player, position={q: 0, r: 5}, facing=Facing.North (default), heat=0, movementThisTurn=MovementType.Stationary, hexesMovedThisTurn=0, pilotWounds=0, pilotConscious=true, destroyed=false, lockState=LockState.Pending, prone=false, shutdown=false

#### Scenario: Create initial unit state with explicit facing

- **GIVEN** unit id="mech-2", side=GameSide.Opponent, startPosition={q: 1, r: -5}
- **WHEN** `createInitialUnitState(unit, startPosition, Facing.South)` is called
- **THEN** facing SHALL be Facing.South

#### Scenario: Initial unit has empty damage tracking

- **THEN** a new unit SHALL have destroyedLocations=[], destroyedEquipment=[], pendingPSRs=[], weaponsFiredThisTurn=[], jammedWeapons=[]
- **AND** componentDamage SHALL be engineHits=0, gyroHits=0, sensorHits=0, lifeSupport=0, cockpitHit=false, weaponsDestroyed=[], heatSinksDestroyed=0, jumpJetsDestroyed=0, actuators={}

### Requirement: Event-Sourced State Derivation

State SHALL be derived by applying events in order to the initial state. `deriveStateAtSequence` applies only events with sequence ≤ N; `deriveStateAtTurn` only events with turn ≤ N.

#### Scenario: Derive state from empty event list

- **THEN** `deriveState("game-001", [])` SHALL equal `createInitialGameState("game-001")`

#### Scenario: Derive state from event sequence

- **GIVEN** events [GameCreated, GameStarted, PhaseChanged]
- **THEN** `deriveState("game-001", events)` SHALL apply each via `applyEvent` in order and reflect all three

#### Scenario: Derive state at specific sequence number

- **GIVEN** 50 events with sequences 1-50
- **THEN** `deriveStateAtSequence("game-001", events, 25)` SHALL apply only sequence ≤ 25

#### Scenario: Derive state at specific turn

- **GIVEN** events spanning turns 1-5
- **THEN** `deriveStateAtTurn("game-001", events, 3)` SHALL apply only turn ≤ 3, ignoring turns 4-5

#### Scenario: Deterministic replay produces identical state

- **THEN** two `deriveState` calls with identical inputs SHALL return deeply equal states

### Requirement: GameCreated Event Handler

GameCreated SHALL set status=Setup and add its units at deployment positions: Player units on row r=5 (south edge) facing North, Opponent units on row r=-5 (north edge) facing South. Multiple units on a side take sequential columns.

#### Scenario: Apply GameCreated with two units

- **GIVEN** units=[{id: "mech-1", side: Player}, {id: "mech-2", side: Opponent}]
- **THEN** status SHALL be GameStatus.Setup and both units SHALL exist
- **AND** "mech-1" SHALL be at row 5 facing North and "mech-2" at row -5 facing South

#### Scenario: Multiple player units get sequential columns

- **GIVEN** 3 Player units
- **THEN** they SHALL be at q=-2, q=-1, q=0, all at r=5

### Requirement: GameStarted Event Handler

GameStarted SHALL set status=Active, turn=1, phase=Initiative, `firstMover`=payload.firstSide and turnEvents=[].

#### Scenario: Apply GameStarted event

- **GIVEN** status=Setup and GameStarted with firstSide=GameSide.Player
- **THEN** status=GameStatus.Active, turn=1, phase=GamePhase.Initiative, firstMover=GameSide.Player, turnEvents=[]

### Requirement: GameEnded Event Handler

GameEnded SHALL set status=Completed and record `result.winner` and `result.reason`.

#### Scenario: Apply GameEnded with winner

- **GIVEN** an active game and GameEnded with winner=GameSide.Player, reason="destruction"
- **THEN** status=GameStatus.Completed, result.winner=GameSide.Player, result.reason="destruction"

#### Scenario: Apply GameEnded with draw

- **GIVEN** GameEnded with winner="draw", reason="turn_limit"
- **THEN** result.winner="draw" and result.reason="turn_limit"

### Requirement: Phase Transition Handler

PhaseChanged SHALL set the new phase, reset activationIndex to 0, set every unit's lockState=Pending, pendingAction=undefined and damageThisPhase=0, and append itself to turnEvents. A change to Movement SHALL also reset every unit's movementThisTurn=Stationary and hexesMovedThisTurn=0.

#### Scenario: Apply PhaseChanged resets lock states

- **GIVEN** "mech-1" with lockState=Locked, damageThisPhase=15, and PhaseChanged to WeaponAttack
- **THEN** all units SHALL have lockState=Pending, pendingAction=undefined, damageThisPhase=0
- **AND** phase=GamePhase.WeaponAttack and activationIndex=0

#### Scenario: PhaseChanged to Movement resets movement tracking

- **GIVEN** "mech-1" with movementThisTurn=Walk, hexesMovedThisTurn=5, and PhaseChanged to Movement
- **THEN** all units SHALL have movementThisTurn=MovementType.Stationary and hexesMovedThisTurn=0

#### Scenario: PhaseChanged appends to turnEvents

- **GIVEN** turnEvents with 2 events
- **THEN** after PhaseChanged turnEvents SHALL hold 3 (the 2 plus PhaseChanged)

### Requirement: Turn Started Handler

TurnStarted SHALL set turn=event.turn, phase=Initiative, activationIndex=0, turnEvents=[TurnStarted] and every unit's weaponsFiredThisTurn=[].

#### Scenario: Apply TurnStarted event

- **GIVEN** turn=2 and TurnStarted with event.turn=3
- **THEN** turn=3, phase=GamePhase.Initiative, activationIndex=0 and turnEvents SHALL contain only that TurnStarted

#### Scenario: TurnStarted resets weapons fired

- **GIVEN** "mech-1" with weaponsFiredThisTurn=["ppc-1", "laser-2"]
- **THEN** after TurnStarted all units SHALL have weaponsFiredThisTurn=[]

### Requirement: Initiative Handler

InitiativeRolled SHALL set `initiativeWinner`=payload.winner and `firstMover`=payload.movesFirst.

#### Scenario: Apply InitiativeRolled event

- **GIVEN** InitiativeRolled with winner=GameSide.Opponent, movesFirst=GameSide.Player
- **THEN** initiativeWinner=GameSide.Opponent and firstMover=GameSide.Player

### Requirement: Movement Event Handlers

Movement replay SHALL record whether a unit entered its current hull-down state through a backward step, so combat projection can apply vehicle backed-entry side-table rules.

#### Scenario: Hull-down entry records backward movement

- **GIVEN** `MovementDeclared` with `hullDownEntryAttempt: true` and a `steps` entry of `kind: "forward"` with direction `"backward"`
- **THEN** derived state SHALL have `hullDown: true` and `hullDownEnteredBackwards: true`

#### Scenario: Hull-down exit clears backward-entry state

- **GIVEN** a unit with `hullDown: true` and `hullDownEnteredBackwards: true`
- **WHEN** a `MovementDeclared` exits, goes prone from, or successfully stands out of hull-down
- **THEN** `hullDown` SHALL be false and `hullDownEnteredBackwards` SHALL no longer be true

### Requirement: Attack Event Handlers

AttackDeclared SHALL set the attacker's lockState=Planning. AttackLocked SHALL set the actor's lockState=Locked and increment activationIndex.

#### Scenario: Apply AttackDeclared event

- **GIVEN** "mech-1" with lockState=Pending and AttackDeclared with attackerId="mech-1"
- **THEN** "mech-1" lockState SHALL be LockState.Planning

#### Scenario: Apply AttackLocked event

- **GIVEN** "mech-1" with lockState=Planning, activationIndex=1, and AttackLocked with actorId="mech-1"
- **THEN** "mech-1" lockState SHALL be LockState.Locked and activationIndex SHALL be 2

### Requirement: Damage Applied Handler

DamageApplied SHALL set the location's armor and structure to the payload remainders, add `damage` to damageThisPhase, add `criticals` to destroyedEquipment, and on `locationDestroyed` add the location to destroyedLocations without duplicates. Destroying a side torso (front or rear) SHALL also destroy the same-side arm and set its armor and structure to 0.

#### Scenario: Apply DamageApplied to armor only

- **GIVEN** "mech-2" with armor.CT=20, structure.CT=15, and DamageApplied location="CT", damage=5, armorRemaining=15, structureRemaining=15, locationDestroyed=false
- **THEN** armor.CT=15, structure.CT=15, destroyedLocations unchanged and damageThisPhase increased by 5

#### Scenario: Apply DamageApplied with location destruction

- **GIVEN** destroyedLocations=[] and DamageApplied location="RA", armorRemaining=0, structureRemaining=0, locationDestroyed=true
- **THEN** "RA" SHALL be added to destroyedLocations

#### Scenario: Side torso destruction cascades to arm

- **GIVEN** destroyedLocations=[] and DamageApplied location="left_torso", locationDestroyed=true
- **THEN** destroyedLocations SHALL gain "left_torso" and "left_arm", with armor.left_arm=0 and structure.left_arm=0

#### Scenario: Right torso destruction cascades to right arm

- **GIVEN** DamageApplied location="right_torso", locationDestroyed=true
- **THEN** destroyedLocations SHALL contain "right_torso" and "right_arm"

#### Scenario: Side torso rear destruction cascades to arm

- **GIVEN** DamageApplied location="left_torso_rear", locationDestroyed=true
- **THEN** destroyedLocations SHALL contain "left_arm"

#### Scenario: No duplicate destroyed locations on repeated damage

- **GIVEN** destroyedLocations=["left_torso", "left_arm"] and DamageApplied location="left_torso", locationDestroyed=true
- **THEN** neither "left_torso" nor "left_arm" SHALL be duplicated

#### Scenario: DamageApplied with criticals adds to destroyed equipment

- **GIVEN** destroyedEquipment=[] and criticals=["medium-laser-1", "heat-sink-2"]
- **THEN** destroyedEquipment SHALL contain ["medium-laser-1", "heat-sink-2"]

#### Scenario: DamageApplied accumulates damageThisPhase

- **GIVEN** damageThisPhase=10 and damage=8
- **THEN** damageThisPhase SHALL be 18

### Requirement: Heat Change Handler

HeatGenerated and HeatDissipated SHALL share one handler that sets unit heat to `payload.newTotal`.

#### Scenario: Apply HeatGenerated event

- **GIVEN** "mech-1" heat=5 and HeatGenerated newTotal=15
- **THEN** heat SHALL be 15

#### Scenario: Apply HeatDissipated event

- **GIVEN** "mech-1" heat=20 and HeatDissipated newTotal=10
- **THEN** heat SHALL be 10

#### Scenario: Both HeatGenerated and HeatDissipated use same handler

- **THEN** either event SHALL set heat to `payload.newTotal` regardless of type

### Requirement: Pilot Status Handlers

PilotHit SHALL set pilotWounds=totalWounds. When a consciousness check was required, pilotConscious SHALL equal its result; otherwise it is unchanged. UnitDestroyed SHALL set destroyed=true.

#### Scenario: Apply PilotHit with consciousness check passed

- **GIVEN** pilotWounds=0, pilotConscious=true and PilotHit totalWounds=1, required=true, passed=true
- **THEN** pilotWounds=1 and pilotConscious=true

#### Scenario: Apply PilotHit with consciousness check failed

- **GIVEN** pilotWounds=1 and PilotHit totalWounds=2, required=true, passed=false
- **THEN** pilotWounds=2 and pilotConscious=false

#### Scenario: Apply PilotHit without consciousness check

- **GIVEN** pilotConscious=true and PilotHit with consciousnessCheckRequired=false
- **THEN** pilotConscious SHALL remain true

#### Scenario: Apply UnitDestroyed event

- **GIVEN** "mech-2" destroyed=false and UnitDestroyed unitId="mech-2"
- **THEN** destroyed SHALL be true

### Requirement: Critical Hit Handler

CriticalHitResolved SHALL update componentDamage by `componentType`: `engine` → engineHits+1; `gyro` → gyroHits+1; `sensor` → sensorHits+1; `cockpit` → cockpitHit=true; `weapon` → append componentName to weaponsDestroyed; `heat_sink` → heatSinksDestroyed+1; `jump_jet` → jumpJetsDestroyed+1; `actuator` → actuators[componentName]=true; `life_support` → lifeSupport+1.

#### Scenario: Apply CriticalHitResolved for engine

- **GIVEN** engineHits=0
- **THEN** engineHits SHALL be 1

#### Scenario: Apply CriticalHitResolved for gyro

- **GIVEN** gyroHits=0
- **THEN** gyroHits SHALL be 1

#### Scenario: Apply CriticalHitResolved for sensor

- **GIVEN** sensorHits=1
- **THEN** sensorHits SHALL be 2

#### Scenario: Apply CriticalHitResolved for cockpit

- **GIVEN** cockpitHit=false
- **THEN** cockpitHit SHALL be true

#### Scenario: Apply CriticalHitResolved for weapon

- **GIVEN** weaponsDestroyed=[] and componentName="ppc-1"
- **THEN** weaponsDestroyed SHALL be ["ppc-1"]

#### Scenario: Apply CriticalHitResolved for heat sink

- **GIVEN** heatSinksDestroyed=2
- **THEN** heatSinksDestroyed SHALL be 3

#### Scenario: Apply CriticalHitResolved for jump jet

- **GIVEN** jumpJetsDestroyed=0
- **THEN** jumpJetsDestroyed SHALL be 1

#### Scenario: Apply CriticalHitResolved for actuator

- **GIVEN** actuators={} and componentName="lower_leg"
- **THEN** actuators SHALL contain { lower_leg: true }

#### Scenario: Apply CriticalHitResolved for life support

- **GIVEN** lifeSupport=0
- **THEN** lifeSupport SHALL be 1

### Requirement: Piloting Skill Roll Handlers

PSRTriggered SHALL append `{entityId, reason, additionalModifier, triggerSource}` to pendingPSRs. PSRResolved SHALL remove the pending PSR with the matching reason. UnitFell SHALL set prone=true, facing=newFacing and pendingPSRs=[].

#### Scenario: Apply PSRTriggered adds to pending queue

- **GIVEN** "mech-2" pendingPSRs=[] and PSRTriggered reason="20+ damage", additionalModifier=1, triggerSource="damage"
- **THEN** pendingPSRs SHALL hold one entry with entityId="mech-2" and those values

#### Scenario: Apply PSRResolved removes from pending queue

- **GIVEN** pendingPSRs=[{reason: "20+ damage", ...}, {reason: "gyro_hit", ...}] and PSRResolved reason="20+ damage"
- **THEN** pendingPSRs SHALL be [{reason: "gyro_hit", ...}]

#### Scenario: Apply UnitFell sets prone and clears PSRs

- **GIVEN** prone=false, facing=North, pendingPSRs=[{reason: "20+ damage"}] and UnitFell newFacing=South
- **THEN** prone=true, facing=South and pendingPSRs=[]

### Requirement: Physical Attack Handlers

PhysicalAttackDeclared SHALL set the attacker's lockState=Planning. PhysicalAttackResolved with hit=true SHALL add `damage` to the target's damageThisPhase; a miss SHALL return state unchanged.

#### Scenario: Apply PhysicalAttackDeclared event

- **GIVEN** "mech-1" lockState=Pending and PhysicalAttackDeclared attackerId="mech-1"
- **THEN** lockState SHALL be LockState.Planning

#### Scenario: Apply PhysicalAttackResolved with hit

- **GIVEN** "mech-2" damageThisPhase=5 and PhysicalAttackResolved targetId="mech-2", hit=true, damage=10
- **THEN** damageThisPhase SHALL be 15

#### Scenario: Apply PhysicalAttackResolved with miss

- **GIVEN** damageThisPhase=5 and hit=false
- **THEN** state SHALL be unchanged

### Requirement: Shutdown and Startup Handlers

ShutdownCheck with shutdownOccurred=true SHALL set shutdown=true. StartupAttempt with success=true SHALL set shutdown=false. Otherwise state is unchanged.

#### Scenario: Apply ShutdownCheck with shutdown occurred

- **GIVEN** shutdown=false and shutdownOccurred=true
- **THEN** shutdown SHALL be true

#### Scenario: Apply ShutdownCheck without shutdown

- **GIVEN** shutdown=false and shutdownOccurred=false
- **THEN** state SHALL be unchanged

#### Scenario: Apply StartupAttempt with success

- **GIVEN** shutdown=true and success=true
- **THEN** shutdown SHALL be false

#### Scenario: Apply StartupAttempt with failure

- **GIVEN** shutdown=true and success=false
- **THEN** state SHALL be unchanged (still shut down)

### Requirement: Ammo Consumption Handler

AmmoConsumed SHALL set `ammoState[binId].remainingRounds` = roundsRemaining. An unknown bin is a no-op.

#### Scenario: Apply AmmoConsumed event

- **GIVEN** "mech-1" bin "lrm-ammo-1" remainingRounds=240 and AmmoConsumed binId="lrm-ammo-1", roundsRemaining=230
- **THEN** `ammoState["lrm-ammo-1"].remainingRounds` SHALL be 230

#### Scenario: Apply AmmoConsumed for nonexistent bin is no-op

- **GIVEN** no bin "lrm-ammo-99" and AmmoConsumed binId="lrm-ammo-99"
- **THEN** state SHALL be unchanged

### Requirement: Info-Only Events

These events SHALL return state unchanged: TurnEnded; InitiativeOrderSet (initiative comes from InitiativeRolled); AttacksRevealed (simultaneous-resolution marker); AttackResolved (damage comes from DamageApplied); HeatEffectApplied (heat comes from HeatGenerated/HeatDissipated); CriticalHit (legacy; handled by CriticalHitResolved); FacingChanged (legacy; facing comes from MovementDeclared); AmmoExplosion (logging only; damage comes from DamageApplied); and any unrecognized type.

#### Scenario: TurnEnded event is no-op

- **THEN** TurnEnded SHALL leave state unchanged

#### Scenario: InitiativeOrderSet event is no-op

- **THEN** InitiativeOrderSet SHALL leave state unchanged

#### Scenario: AttacksRevealed event is no-op

- **THEN** AttacksRevealed SHALL leave state unchanged

#### Scenario: AttackResolved event is no-op

- **THEN** AttackResolved SHALL leave state unchanged

#### Scenario: HeatEffectApplied event is no-op

- **THEN** HeatEffectApplied SHALL leave state unchanged

#### Scenario: CriticalHit event is no-op

- **THEN** CriticalHit SHALL leave state unchanged

#### Scenario: FacingChanged event is no-op

- **THEN** FacingChanged SHALL leave state unchanged

#### Scenario: AmmoExplosion event is no-op

- **THEN** AmmoExplosion SHALL leave state unchanged

#### Scenario: Unknown event type is no-op

- **THEN** an unrecognized event type SHALL leave state unchanged

### Requirement: State Query Functions

The system SHALL provide these queries:

- `getActiveUnits(state, side)`: that side's units that are not destroyed and have a conscious pilot.
- `getUnitsAwaitingAction(state)`: non-destroyed units with lockState=Pending.
- `allUnitsLocked(state)`: true when every non-destroyed, conscious unit is Locked or Resolved.
- `isGameOver(state)`: true when status=Completed.

#### Scenario: Get active units for a side

- **GIVEN** "mech-1" (Player, alive, conscious), "mech-2" (Player, destroyed), "mech-3" (Opponent, alive, conscious), "mech-4" (Player, alive, unconscious)
- **THEN** `getActiveUnits(state, GameSide.Player)` SHALL return only "mech-1"

#### Scenario: Get units awaiting action

- **GIVEN** "mech-1" (alive, Pending), "mech-2" (alive, Locked), "mech-3" (destroyed, Pending)
- **THEN** `getUnitsAwaitingAction(state)` SHALL return only "mech-1"

#### Scenario: All units locked check

- **GIVEN** every non-destroyed, conscious unit is Locked or Resolved
- **THEN** `allUnitsLocked(state)` SHALL be true

#### Scenario: Not all units locked

- **GIVEN** one alive, conscious unit is Pending
- **THEN** `allUnitsLocked(state)` SHALL be false

#### Scenario: Check if game is over

- **THEN** `isGameOver` SHALL be true for status=Completed

#### Scenario: Game not over when active

- **THEN** `isGameOver` SHALL be false for status=Active

### Requirement: Victory Condition Evaluation

`checkVictoryConditions(state, config)` SHALL return:

- the surviving side when every unit of the other side is destroyed;
- `"draw"` when every unit on both sides is destroyed;
- when a nonzero `config.turnLimit` has been reached (e.g. turn=11 with turnLimit=10): the side with more surviving units, or `"draw"` if equal;
- otherwise `null` (game continues). `turnLimit=0` means no turn limit.

#### Scenario: Player wins by elimination

- **GIVEN** all Opponent units destroyed, at least one Player unit alive, turnLimit=10
- **THEN** the result SHALL be GameSide.Player

#### Scenario: Opponent wins by elimination

- **GIVEN** all Player units destroyed and at least one Opponent unit alive
- **THEN** the result SHALL be GameSide.Opponent

#### Scenario: Mutual destruction results in draw

- **GIVEN** all units on both sides destroyed
- **THEN** the result SHALL be "draw"

#### Scenario: Turn limit reached with player advantage

- **GIVEN** turn=11, turnLimit=10, Player 2 survivors, Opponent 1
- **THEN** the result SHALL be GameSide.Player

#### Scenario: Turn limit reached with equal forces

- **GIVEN** turn=11, turnLimit=10, 2 survivors each
- **THEN** the result SHALL be "draw"

#### Scenario: No turn limit (turnLimit=0)

- **GIVEN** turn=50, turnLimit=0, both sides with survivors
- **THEN** the result SHALL be null

#### Scenario: Game continues when both sides have surviving units

- **GIVEN** turn=5, turnLimit=10, both sides with survivors
- **THEN** the result SHALL be null

### Requirement: State Consistency Invariants

Handlers SHALL return early for nonexistent or destroyed units, and phase changes SHALL reset only lockState, pendingAction and damageThisPhase.

#### Scenario: Destroyed unit remains destroyed through subsequent events

- **GIVEN** "mech-2" destroyed=true and later MovementDeclared and AttackDeclared referencing it
- **THEN** it SHALL remain destroyed with no state change

#### Scenario: Phase changes preserve unit damage state

- **GIVEN** "mech-1" armor.CT=5, structure.CT=10, pilotWounds=1, then PhaseChanged
- **THEN** armor.CT=5, structure.CT=10 and pilotWounds=1 SHALL remain; only lockState, pendingAction and damageThisPhase reset

#### Scenario: Full battle event sequence produces valid end state

- **GIVEN** [GameCreated(2 units), GameStarted, TurnStarted(turn 1), InitiativeRolled, PhaseChanged(Movement), MovementDeclared(mech-1), MovementLocked(mech-1), PhaseChanged(WeaponAttack), AttackDeclared(mech-1 targets mech-2), AttackLocked(mech-1), DamageApplied(mech-2 CT, locationDestroyed=false)]
- **THEN** `deriveState` SHALL yield status=Active, turn=1, "mech-1" moved with lockState=Locked, and "mech-2" with reduced armor at the damaged location

### Requirement: Per-Unit Combat-Behavior Envelope

`IUnitGameState` SHALL expose family-specific combat data only through `combatState`. Its `kind` selects the type of `state`. Producers replace this value on change. Rendering, fog redaction and multiplayer consumers MUST treat it as immutable.

#### Scenario: Envelope shape

- **THEN** `combatState` SHALL be one of `{ kind: 'aero'; state: IAerospaceCombatState }`, `{ kind: 'vehicle'; state: IVehicleCombatState }`, `{ kind: 'proto'; state: IProtoMechCombatState }`, `{ kind: 'platoon'; state: IInfantryCombatState }` or `{ kind: 'squad'; state: IBattleArmorCombatState }`
- **AND** it SHALL be optional so mech-only callers may omit it

#### Scenario: Single-channel rule

- **WHEN** a renderer or sync consumer needs per-type combat data
- **THEN** it SHALL read it only from `combatState`, never from parallel per-type maps, side-channels or out-of-band lookups

### Requirement: Combat-State Seeding at Initialization

`createInitialUnitState` SHALL seed `combatState.kind === "vehicle"` for vehicle-family units (`VEHICLE`, `VTOL`, `SUPPORT_VEHICLE`) that supply `vehicleInit`.

#### Scenario: Vehicle init seeds vehicle combat state

- **GIVEN** a `VEHICLE`, `VTOL` or `SUPPORT_VEHICLE` unit with `vehicleInit.motionType`, `vehicleInit.originalCruiseMP`, `vehicleInit.armor` and `vehicleInit.structure`
- **THEN** initial state SHALL have `combatState.kind === "vehicle"` preserving motion type, turret type, starting motive state, armor, structure and, when supplied, VTOL altitude

#### Scenario: Missing vehicle init is rejected

- **GIVEN** a vehicle-family unit missing `vehicleInit` or a required field
- **THEN** initialization SHALL throw an error naming the unit id and missing field

### Requirement: Discriminated Initialization Assertion

`createInitialUnitState` SHALL throw a typed error when a unit whose `unitType` is one of the four supported per-type discriminants lacks the construction inputs needed to seed `combatState`, rather than silently defaulting, so compendium or lobby gaps surface at session creation.

#### Scenario: Missing aerospace inputs

- **GIVEN** an `AEROSPACE_FIGHTER` unit lacking `maxSI`, `armorByArc` or `heatSinks`
- **THEN** `createInitialUnitState(unit, position)` SHALL throw an error naming the unit id and missing field(s)

#### Scenario: Aerospace inputs present

- **GIVEN** the same unit with those fields populated
- **THEN** it SHALL return `combatState.kind === 'aero'` without error

### Requirement: Aerospace Altitude Field

`IAerospaceCombatState` SHALL carry `altitude`: 0 = landed, positive integers = airborne altitude bands per BattleTech aerospace rules. `createAerospaceCombatState` SHALL accept optional `altitude`, defaulting to `1` (airborne), matching `AerospaceToken`'s prior render fallback. `velocity` is not part of this state; consumers needing it SHALL use `0`, with a TODO marker pointing at "movement slice 2".

#### Scenario: Default altitude on construction

- **THEN** `createAerospaceCombatState({...})` without `altitude` SHALL have `altitude` = `1`

#### Scenario: Explicit landed altitude

- **THEN** `createAerospaceCombatState({..., altitude: 0})` SHALL have `altitude` = `0` and renderers SHALL treat the unit as landed

### Requirement: Component Damage Preserves Actuator Location When Available

When the critical-hit resolver receives a combat location, component damage SHALL record actuator damage by that location.

#### Scenario: Actuator critical hit records location-keyed damage

- **GIVEN** an actuator critical slot destroyed in a known location
- **THEN** the aggregate actuator flag SHALL stay set for existing consumers
- **AND** the actuator SHALL also be marked under `actuatorsByLocation` for that location

### Requirement: Physical Attack Declaration Payloads

`PhysicalAttackDeclared` SHALL keep the player-facing selection needed by resolution and replay.

#### Scenario: Physical declaration preserves selected hit table

- **GIVEN** a declaration accepted from a rules-backed map projection that selected a physical hit-location table
- **THEN** the `PhysicalAttackDeclared` payload SHALL include that `hitTable`
- **AND** resolution SHALL prefer the declared table over recalculating from incomplete attacker-only context

### Requirement: Vehicle Combat-State Replay

During replay, vehicle damage and vehicle-specific events SHALL update the `combatState.kind === "vehicle"` envelope so derived state matches the event log.

#### Scenario: DamageApplied mirrors vehicle armor and structure

- **WHEN** `DamageApplied` replays against a vehicle location
- **THEN** top-level armor and structure SHALL update as before
- **AND** the inner vehicle state's armor, structure and destroyed locations SHALL update for that location

#### Scenario: Motive events mutate vehicle motive state

- **WHEN** `MotiveDamaged`, `VehicleImmobilized`, `TurretLocked` or `VehicleCrewStunned` replays
- **THEN** the inner state SHALL reflect the motive penalty, immobilized flag, turret lock or crew-stun duration respectively

### Requirement: Vehicle Critical Replay State

The reducer SHALL mirror replayed vehicle critical effects into the vehicle envelope.

#### Scenario: Vehicle engine critical is replayed

- **WHEN** `CriticalHitResolved` with `effect: "engine_hit"` replays
- **THEN** `motive.engineHits` SHALL increase by one

#### Scenario: Vehicle driver critical is replayed

- **WHEN** `CriticalHitResolved` with `effect: "driver_hit"` replays
- **THEN** `motive.driverHits` SHALL increase by one

#### Scenario: Vehicle ammo critical destruction is replayed

- **WHEN** a crit-induced `AmmoExplosion` and matching `UnitDestroyed` replay
- **THEN** the unit SHALL be destroyed and the inner state SHALL carry `destructionCause: "ammo_explosion"`

### Requirement: Representable Vehicle Critical Replay Effects

The reducer SHALL mirror representable vehicle critical effects into the vehicle envelope.

#### Scenario: Fuel tank critical destroys the vehicle

- **WHEN** `CriticalHitResolved` with `effect: "fuel_tank"` replays
- **THEN** the vehicle state SHALL be destroyed with inner cause `fuel_tank_explosion`

#### Scenario: Turret lock critical updates turret lock state

- **WHEN** `TurretLocked` replays after a `turret_locked` critical
- **THEN** the affected turret SHALL be marked locked

#### Scenario: Rotor destroyed critical immobilizes a VTOL

- **WHEN** `CriticalHitResolved` with `effect: "rotor_destroyed"` replays for a VTOL
- **THEN** its motive state SHALL be immobilized

#### Scenario: Vehicle damage replay updates inner armor and structure

- **WHEN** `DamageApplied` replays against a vehicle location
- **THEN** the envelope SHALL update the matching inner armor and structure
- **AND** destroyed locations SHALL be recorded inside the vehicle state, not only on the outer unit

#### Scenario: Weapon critical replay records availability state

- **WHEN** `CriticalHitResolved` with `effect: "weapon_destroyed"` replays for a mounted vehicle weapon
- **THEN** that weapon SHALL be unavailable in the envelope

#### Scenario: Critical destruction cause survives unit destruction replay

- **GIVEN** a vehicle already destroyed by a critical with a critical-specific cause
- **WHEN** a later `UnitDestroyed` for it replays
- **THEN** the envelope SHALL keep the critical-specific cause, not a generic unit-destroyed cause

### Requirement: Interpretation of Standalone Runner History

The fold SHALL stay deterministic for standalone runner logs, replaying stored events in supplied order. It SHALL NOT imply reconstruction of omitted phase boundaries or runner-private bookkeeping, and SHALL NOT weaken interactive, auto-resolve, multiplayer journal or P2P replay contracts.

#### Scenario: Interpret emitted turn and terminal events

- **GIVEN** a runner log with `TurnStarted` and a final `GameEnded`
- **WHEN** a prefix through a turn start, or the whole log, replays
- **THEN** the turn SHALL reflect the emitted turn-start boundary
- **AND** the full replay's completed status, winner and reason SHALL reflect `GameEnded`

#### Scenario: Missing phase boundaries do not establish private-state equality

- **GIVEN** a standalone runner log without `PhaseChanged`
- **WHEN** `deriveState` replays it
- **THEN** the only guarantee SHALL be ordered deterministic playback; no match of runner-private unit state, derived phase state or authoritative resume SHALL be inferred
- **AND** no synthetic event, payload change, persisted-format change or runtime admission fence SHALL be added

### Requirement: Vehicle Crew Stun Round Countdown

A positive vehicle `crewStunnedPhases` counter SHALL decrease by one at the next round's Initiative boundary (MegaMek 48fcb2f64 Tank.java:1112-1121). The persisted field keeps the name `crewStunnedPhases` although it counts rounds.

#### Scenario: Countdown and floor

- **GIVEN** two rounds of crew stun
- **WHEN** successive rounds begin
- **THEN** the counter SHALL become one, then zero, and stay zero

#### Scenario: Intra-round and duplicate events

- **WHEN** phases advance within a round, or an already-applied round boundary repeats
- **THEN** the counter SHALL be unchanged

#### Scenario: Runner and replay

- **GIVEN** the same vehicle state before a new round
- **WHEN** the standalone runner resets live state and the reducer folds the matching TurnStarted
- **THEN** vehicle combat state SHALL be equal
- **AND** the countdown SHALL leave nonvehicle state and unrelated vehicle fields unchanged

#### Scenario: Existing critical effects

- **WHEN** crew stun is applied repeatedly
- **THEN** each repeated stun SHALL follow `Requirement: Repeated vehicle crew stun increment`

### Requirement: Repeated vehicle crew stun increment

Per MegaMek 48fcb2f64 `Tank.stunCrew`: a zero `crewStunnedPhases` becomes two; a positive one gains one. Direct critical resolution and critical-event reduction SHALL share this rule, including commander/copilot effects that stun the crew. The update SHALL preserve unrelated state and not mutate its input. The once-per-round Initiative countdown is unchanged.

#### Scenario: First stun and repeated stuns

- **GIVEN** zero stun rounds
- **WHEN** successive stuns arrive within one round
- **THEN** the counter SHALL become two, three, then four
- **AND** crew-stunned, commander-hit and copilot-hit effects SHALL all use this rule

#### Scenario: Stun after countdown or expiry

- **GIVEN** a counter that has counted down to one or zero
- **WHEN** stunned again
- **THEN** it SHALL become two either way, and further countdown SHALL occur only at the round boundary

#### Scenario: Live and replay parity

- **GIVEN** a valid vehicle critical history with repeated stuns
- **THEN** live application and event hydration SHALL derive identical stun state
- **AND** the standalone runner's round reset SHALL agree with the replay round boundary
- **AND** interactive and autonomous engine phase loops SHALL expire repeated stun at that boundary

#### Scenario: Preserve crew and persistence contracts

- **WHEN** a stun-producing critical updates the counter
- **THEN** unrelated state and the input object SHALL be unchanged
- **AND** commander wound and destruction behavior, persisted field names and event payload shapes SHALL be unchanged

## Dependencies

- **game-event-system**: `IGameEvent` and typed payloads consumed by `applyEvent`
- **event-store**: persistent event storage that state is derived from
- Used by **game-session-management** (`deriveState`), **combat-analytics**, **battle-replay** (`deriveStateAtSequence`), **tactical-map-interface** and AI/opponent logic
