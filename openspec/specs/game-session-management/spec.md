# Game Session Management Specification

## Purpose

Top-level orchestrator for tactical play. A session drives the turn loop (Initiative → Movement → WeaponAttack → PhysicalAttack → Heat → End), decides when actions are valid, sequences resolution and enforces phase discipline, while delegating mechanics to to-hit, hit location, damage, critical hits, PSRs, falls, heat and ammo. Every action appends an immutable event, and current state is always `deriveState` over the full log (game-state-management), giving deterministic replay and a complete audit trail. Also covers skirmish/encounter launch, networked and recovered sessions, campaign outcome hand-off, encounter persistence and the gameplay/encounter/quick-game stores.

**Implementation**: `src/utils/gameplay/gameSession.ts`

## Requirements

### Requirement: Session Creation

`createGameSession(config, units)` SHALL return a session with a UUID v4 id by default, ISO 8601 `createdAt`/`updatedAt`, the stored config and units, an event log of exactly one GameCreated, and `currentState` derived from it.

#### Scenario: Create session with valid config and units

- **GIVEN** a valid config, no assigned match ID and 2 `IGameUnit`s (one Player, one Opponent)
- **THEN** the session SHALL have a unique UUID v4 id, ISO 8601 timestamps, the config and units, exactly 1 GameCreated event, and `currentState` = `deriveState` of that event

#### Scenario: Session initial state reflects setup status

- **THEN** a new session's state SHALL be status=GameStatus.Setup, turn=0, phase=GamePhase.Initiative

#### Scenario: A host creates an accepted match

- **WHEN** the authority supplies the accepted match ID
- **THEN** the session and its opening use that ID and later events retain it

### Requirement: Session Lifecycle (Start and End)

Lifecycle SHALL be Setup → Active → Completed. `startGame` requires Setup; `endGame` requires Active.

#### Scenario: Start game from setup state

- **GIVEN** a Setup session
- **WHEN** `startGame(session, GameSide.Player)` is called
- **THEN** GameStarted SHALL be appended and status SHALL be GameStatus.Active

#### Scenario: Start game rejects non-setup state

- **GIVEN** an Active session
- **THEN** `startGame` SHALL throw "Game is not in setup state"

#### Scenario: End game with destruction victory

- **WHEN** `endGame(session, GameSide.Player, 'destruction')` is called on an Active session
- **THEN** GameEnded SHALL be appended with winner=Player, reason="destruction", and status SHALL become GameStatus.Completed

#### Scenario: End game with draw by concession

- **WHEN** `endGame(session, 'draw', 'concede')` is called
- **THEN** GameEnded SHALL have winner="draw", reason="concede"

#### Scenario: End game rejects non-active state

- **GIVEN** a Setup session
- **THEN** `endGame(session, GameSide.Player, 'destruction')` SHALL throw "Game is not active"

### Requirement: Immutable Event Append

`appendEvent(session, event)` SHALL return a new session with the event added, state re-derived from all events and `updatedAt` refreshed, leaving the original untouched.

#### Scenario: Append event produces new session

- **GIVEN** a session with N events
- **THEN** the result SHALL have N+1 events, the original SHALL still have N, `currentState` SHALL be `deriveState` of all N+1 and `updatedAt` SHALL be refreshed

#### Scenario: Event query by turn

- **GIVEN** events spanning turns 1–3
- **THEN** `getEventsForTurn(session, 2)` SHALL return only turn=2 events

#### Scenario: Event query by turn and phase

- **GIVEN** turn-2 events in Movement and WeaponAttack
- **THEN** `getEventsForPhase(session, 2, GamePhase.Movement)` SHALL return only turn=2, phase=Movement events

### Requirement: Phase Sequence and Advancement

Phase order SHALL be Initiative → Movement → WeaponAttack → PhysicalAttack → Heat → End, then Initiative with turn+1. `advancePhase` appends PhaseChanged.

#### Scenario: Phase order from Initiative through End

- **THEN** `getNextPhase` SHALL map Initiative→Movement, Movement→WeaponAttack, WeaponAttack→PhysicalAttack, PhysicalAttack→Heat, Heat→End

#### Scenario: End phase wraps to Initiative

- **THEN** `getNextPhase(GamePhase.End)` SHALL return GamePhase.Initiative

#### Scenario: Advance phase emits PhaseChanged event

- **GIVEN** turn 1, phase Movement
- **THEN** `advancePhase` SHALL append PhaseChanged with fromPhase=Movement, toPhase=WeaponAttack, turn=1

#### Scenario: Advance from End increments turn

- **GIVEN** turn 2, phase End
- **THEN** `advancePhase` SHALL append PhaseChanged with turn=3, toPhase=Initiative, and state turn SHALL be 3

### Requirement: Phase Advancement Guards

`canAdvancePhase(session)` SHALL be false unless the game is Active. In Movement, WeaponAttack and PhysicalAttack it SHALL be true only when every unit is Locked (`allUnitsLocked`). Initiative and Heat SHALL always be advanceable.

#### Scenario: Cannot advance Movement phase with unlocked units

- **GIVEN** Active, Movement, at least one unit not Locked
- **THEN** `canAdvancePhase` SHALL be false

#### Scenario: Can advance Movement phase when all units locked

- **GIVEN** Active, Movement, all units Locked (via `allUnitsLocked`)
- **THEN** `canAdvancePhase` SHALL be true

#### Scenario: Cannot advance WeaponAttack phase with unlocked units

- **THEN** with unlocked units in WeaponAttack, `canAdvancePhase` SHALL be false

#### Scenario: Cannot advance PhysicalAttack phase with unlocked units

- **THEN** with unlocked units in PhysicalAttack, `canAdvancePhase` SHALL be false

#### Scenario: Initiative and Heat phases always advanceable

- **THEN** in Initiative or Heat, `canAdvancePhase` SHALL be true regardless of lock state

#### Scenario: Non-active game cannot advance

- **GIVEN** status=GameStatus.Setup
- **THEN** `canAdvancePhase` SHALL be false

### Requirement: Initiative Phase Resolution

`rollInitiative(session, movesFirst?)` SHALL roll 2d6 per side and append InitiativeRolled. Higher roll wins; a tie goes to Player. By default the loser moves first (winner moves second for tactical advantage); an explicit `movesFirst` overrides. It SHALL throw "Not in initiative phase" outside Initiative.

#### Scenario: Player wins initiative with higher roll

- **GIVEN** Player 8, Opponent 5
- **THEN** InitiativeRolled SHALL have winner=Player and movesFirst=Opponent

#### Scenario: Opponent wins initiative

- **GIVEN** Player 4, Opponent 9
- **THEN** winner SHALL be Opponent and movesFirst Player

#### Scenario: Tied initiative defaults to player

- **GIVEN** Player 7, Opponent 7
- **THEN** winner SHALL be Player

#### Scenario: Override movesFirst selection

- **GIVEN** Player wins
- **WHEN** `rollInitiative(session, GameSide.Player)` is called
- **THEN** movesFirst SHALL be Player

#### Scenario: Initiative requires correct phase

- **GIVEN** Movement phase
- **THEN** `rollInitiative` SHALL throw "Not in initiative phase"

### Requirement: Movement Declaration and Locking

In Movement, `declareMovement(session, unitId, from, to, facing, movementType, mpUsed, heatGenerated)` SHALL append MovementDeclared and `lockMovement(session, unitId)` SHALL append MovementLocked. Use [Per-Turn Heat Generation](../heat-management-system/spec.md#requirement-per-turn-heat-generation) for jump heat. Outside Movement it SHALL throw "Not in movement phase"; an unknown unit SHALL throw "Unit <id> not found".

#### Scenario: Declare walking movement

- **GIVEN** Movement phase and unit "mech-1"
- **WHEN** `declareMovement(session, "mech-1", {q:0,r:0}, {q:3,r:2}, Facing.North, MovementType.Walk, 5, 1)` is called
- **THEN** MovementDeclared SHALL be appended for "mech-1" with from, to, facing, movementType=Walk, mpUsed=5, heatGenerated=1

#### Scenario: Declare jumping movement with heat

- **WHEN** `declareMovement(session, "mech-1", from, to, facing, MovementType.Jump, 4, 4)` is called
- **THEN** heatGenerated SHALL be 4

#### Scenario: Lock movement for a unit

- **GIVEN** a declared movement for "mech-1"
- **THEN** `lockMovement(session, "mech-1")` SHALL append MovementLocked for "mech-1"

#### Scenario: Movement rejects wrong phase

- **GIVEN** WeaponAttack phase
- **THEN** `declareMovement` SHALL throw "Not in movement phase"

#### Scenario: Movement rejects unknown unit

- **THEN** `declareMovement(session, "nonexistent", ...)` SHALL throw "Unit nonexistent not found"

### Requirement: Attack Declaration with To-Hit Integration

`declareAttack(session, attackerId, targetId, weapons, range, rangeBracket, firingArc)` SHALL call to-hit-resolution `calculateToHit` with attacker state, target state, range bracket and range, then append AttackDeclared with the final toHitNumber, the modifiers (name, value, source) and per-weapon `weaponAttacks` (weaponId, weaponName, damage, heat). `lockAttack` appends AttackLocked. Outside WeaponAttack it SHALL throw "Not in weapon attack phase".

#### Scenario: Declare attack with to-hit calculation

- **GIVEN** WeaponAttack phase, attacker "mech-1" (gunnery 4) walked, target "mech-2" moved 3 hexes (TMM +1), Medium bracket (+2)
- **WHEN** `declareAttack(session, "mech-1", "mech-2", weapons, range, RangeBracket.Medium, firingArc)` is called
- **THEN** `calculateToHit` SHALL be invoked with attacker state, target state, range bracket and range
- **AND** AttackDeclared SHALL carry the computed toHitNumber and each modifier's name, value and source

#### Scenario: Attack declaration includes weapon data

- **GIVEN** weapons=[{weaponId: "ml-1", weaponName: "Medium Laser", damage: 5, heat: 3}]
- **THEN** AttackDeclared `weaponAttacks` SHALL carry weaponId, weaponName, damage and heat for each weapon

#### Scenario: Lock attack for a unit

- **THEN** `lockAttack(session, "mech-1")` in WeaponAttack SHALL append AttackLocked for "mech-1"

#### Scenario: Attack rejects wrong phase

- **GIVEN** Movement phase
- **THEN** `declareAttack` SHALL throw "Not in weapon attack phase"

### Requirement: Attack Resolution Pipeline

`resolveAttack(session, attackEvent, diceRoller)` SHALL roll each weapon. On a miss it emits AttackResolved hit=false and nothing else for that weapon. On a hit it SHALL: compute the firing arc from positions (spatial-combat-system); roll hit location (`determineHitLocationFromRoll`); emit AttackResolved with hit=true, location and damage; run damage-system `resolveDamage` with full weapon damage (including head hits) and emit DamageApplied per location result; then process criticals, TAC, leg-damage PSR, pilot hits and destruction as below.

#### Scenario: Single weapon hit — full pipeline

- **GIVEN** AttackDeclared toHitNumber=8, "Medium Laser" (damage 5), roll 9
- **THEN** the firing arc SHALL come from spatial-combat-system, location from `determineHitLocationFromRoll`, full damage SHALL apply on a head hit
- **AND** AttackResolved SHALL have hit=true, location and damage, followed by `resolveDamage` and one DamageApplied per location result

#### Scenario: Single weapon miss

- **GIVEN** toHitNumber=8, roll 6
- **THEN** AttackResolved SHALL have hit=false and no DamageApplied, CriticalHitResolved or PilotHit SHALL be emitted for that weapon

#### Scenario: Critical hit processing on structure exposure

- **WHEN** the damage pipeline reports structureDamage > 0 and destroyed=false for a location
- **THEN** critical-hit-resolution `resolveCriticalHits` SHALL run for it and its CriticalHitResolved, PSRTriggered, UnitDestroyed or PilotHit events SHALL be emitted

#### Scenario: Through-Armor Critical on location roll of 2

- **GIVEN** a hit whose location roll totals 2
- **THEN** `checkTACTrigger(2, arcString)` SHALL determine the TAC location; if one is returned, `processTAC` SHALL run and its events SHALL be emitted

#### Scenario: Leg damage triggers PSR

- **WHEN** the pipeline reports structureDamage > 0 on left_leg or right_leg
- **THEN** PSRTriggered SHALL be emitted with reason="Leg damage (internal structure exposed)", triggerSource="leg_damage"
- **AND** at most one such PSR SHALL be triggered per weapon resolution

#### Scenario: Pilot hit from head damage

- **WHEN** the pipeline reports pilotDamage with woundsInflicted > 0
- **THEN** PilotHit SHALL be emitted with wounds, totalWounds, source, consciousnessCheckRequired and consciousnessCheckPassed

#### Scenario: Unit destruction from damage

- **WHEN** the pipeline reports unitDestroyed=true, destructionCause="damage"
- **THEN** UnitDestroyed SHALL be emitted with cause="damage"

#### Scenario: Head hits preserve full weapon damage

- **GIVEN** a 10-damage weapon hitting the head
- **THEN** all 10 SHALL enter the damage pipeline, and the head hit SHALL apply exactly one pilot wound when the head-hit pilot-damage rule is active

### Requirement: Ammo Consumption During Attack Resolution

Before rolling to-hit for a non-energy weapon, the session SHALL call `consumeAmmo` and emit AmmoConsumed (binId, weaponType, roundsConsumed, roundsRemaining). Energy weapons (`isEnergyWeapon` true) consume nothing.

#### Scenario: Non-energy weapon consumes ammo

- **GIVEN** an AC/5 attack with ammo remaining
- **THEN** `consumeAmmo` SHALL run before the to-hit roll and AmmoConsumed SHALL carry binId, weaponType, roundsConsumed, roundsRemaining

#### Scenario: Energy weapon skips ammo consumption

- **GIVEN** a Medium Laser attack
- **THEN** `isEnergyWeapon` SHALL be true and no AmmoConsumed SHALL be emitted

### Requirement: Batch Attack Resolution

`resolveAllAttacks(session, diceRoller)` SHALL resolve every AttackDeclared of the current turn in order via `resolveAttack`.

#### Scenario: Resolve all attacks in a turn

- **GIVEN** 3 AttackDeclared events in turn 2
- **THEN** each SHALL be resolved in order and the session SHALL accumulate all resulting events

### Requirement: Damage PSR Queue

At the end of WeaponAttack, `checkAndQueueDamagePSRs(session)` SHALL emit PSRTriggered (reason "20+ damage", damage trigger source) for each unit that took 20+ damage that phase, skipping destroyed units and units with an unconscious pilot.

#### Scenario: Queue PSR for 20+ damage

- **GIVEN** a unit that took 22 damage this phase
- **THEN** PSRTriggered SHALL be emitted with reason indicating "20+ damage" and the damage triggerSource

#### Scenario: Skip destroyed or unconscious units

- **GIVEN** a destroyed unit or one with pilotConscious=false
- **THEN** no PSR SHALL be queued for it

### Requirement: PSR Resolution with Fall Integration

`resolvePendingPSRs(session, diceRoller)` SHALL resolve each unit's pending PSRs via piloting-skill-rolls `resolveAllPSRs`. The first failure clears the rest (each emitted as PSRResolved passed=false, roll=0) and causes one fall: fall-mechanics `resolveFall` with tonnage=50, current facing, height=0; UnitFell (fallDamage, newFacing, pilotDamage); and PilotHit wounds=1. A destroyed gyro (`isGyroDestroyed`) fails every PSR with targetNumber=Infinity, roll=0 and falls without dice. Destroyed and unconscious units are skipped.

#### Scenario: Successful PSR — unit stays standing

- **GIVEN** "mech-1" piloting 5, 1 pending PSR, roll meeting the target
- **THEN** PSRResolved passed=true SHALL be emitted and no UnitFell

#### Scenario: Failed PSR triggers fall

- **GIVEN** 1 pending PSR and a failed roll
- **THEN** PSRResolved passed=false SHALL be emitted, `resolveFall` SHALL be called with tonnage=50, current facing, height=0
- **AND** UnitFell (fallDamage, newFacing, pilotDamage) and PilotHit wounds=1 SHALL be emitted

#### Scenario: First failure clears remaining PSRs

- **GIVEN** 3 pending PSRs and the first fails
- **THEN** the first SHALL emit PSRResolved passed=false, the other 2 SHALL be cleared as PSRResolved passed=false, roll=0, and exactly one fall SHALL occur

#### Scenario: Gyro destroyed causes automatic fall

- **GIVEN** gyroHits indicating a destroyed gyro and pending PSRs
- **THEN** `isGyroDestroyed` SHALL be true, all PSRs SHALL resolve failed with targetNumber=Infinity, roll=0
- **AND** UnitFell SHALL be emitted without a dice roll, plus PilotHit for fall damage

#### Scenario: Skip destroyed and unconscious units

- **GIVEN** a destroyed unit with pending PSRs
- **THEN** its PSRs SHALL be skipped entirely

### Requirement: Heat Phase Resolution

`resolveHeatPhase(session, diceRoller)` SHALL, per non-destroyed unit: sum heat from movement, weapons and engine criticals (engineHits × ENGINE_HIT_HEAT (5), emitted as HeatGenerated source="external"); dissipate max(0, heatSinks − destroyed sinks) via HeatDissipated; then evaluate thresholds on final heat:

- heat ≥ 30: automatic shutdown (ShutdownCheck targetNumber=Infinity, shutdownOccurred=true) plus PSRTriggered reason="Reactor shutdown", triggerSource="heat_shutdown".
- heat 14–29 with a positive `getShutdownTN(heat)` requires a 2d6 shutdown check. Emit ShutdownCheck with roll and result and the reactor-shutdown PSRTriggered on failure.
- Resolve [Heat-Induced Ammo Explosion](../ammo-explosion-system/spec.md#requirement-heat-induced-ammo-explosion) separately. Emit UnitDestroyed only for a lethal result with the actual cause.
- `getPilotHeatDamage(heat, lifeSupportHits)` > 0: PilotHit with that damage.

Outside Heat it SHALL throw "Not in heat phase".

#### Scenario: Heat generation from movement

- **GIVEN** "mech-1" declared movement with heatGenerated=2
- **THEN** total heat SHALL include 2 movement heat

#### Scenario: Heat generation from weapons

- **GIVEN** weapons generating [3, 3, 1]
- **THEN** total heat SHALL include 7 weapon heat

#### Scenario: Engine critical hit heat generation

- **GIVEN** engineHits=2
- **THEN** engine heat SHALL be 2 × 5 = 10, emitted as HeatGenerated source="external"

#### Scenario: Heat dissipation with functional heat sinks

- **GIVEN** 10 heat sinks, 0 destroyed, heat 15
- **THEN** HeatDissipated SHALL have dissipation=10, newHeat=5

#### Scenario: Heat dissipation reduced by destroyed heat sinks

- **GIVEN** 10 heat sinks, 3 destroyed
- **THEN** dissipation SHALL be max(0, 10 - 3) = 7

#### Scenario: Automatic shutdown at heat >= 30

- **GIVEN** final heat 32
- **THEN** ShutdownCheck targetNumber=Infinity, shutdownOccurred=true and PSRTriggered reason="Reactor shutdown", triggerSource="heat_shutdown" SHALL be emitted

#### Scenario: Shutdown check at heat >= 14

- **GIVEN** final heat 18 and `getShutdownTN(18)` > 0
- **THEN** a 2d6 roll against that target SHALL emit ShutdownCheck with roll and result, and a failure SHALL emit the reactor-shutdown PSRTriggered

#### Scenario: Ammo explosion check at high heat during automatic shutdown

- **GIVEN** final heat ≥ 30 and explosive bins with rounds
- **THEN** the standard ammunition check SHALL still run once, with no explosion on success

#### Scenario: Ammo explosion check at moderate heat

- **GIVEN** heat 19, eligible ammo and an unmodified 2d6 total of 3
- **THEN** `resolveAmmoExplosion` SHALL resolve the selected slot and a surviving unit SHALL NOT emit UnitDestroyed

#### Scenario: Pilot heat damage at extreme heat

- **GIVEN** `getPilotHeatDamage(heat, lifeSupportHits)` > 0
- **THEN** PilotHit SHALL be emitted with that damage

#### Scenario: Skip destroyed units in heat phase

- **THEN** a destroyed unit SHALL get no heat generation, dissipation or checks

#### Scenario: Heat phase rejects wrong phase

- **GIVEN** Movement phase
- **THEN** `resolveHeatPhase` SHALL throw "Not in heat phase"

### Requirement: Replay and Time-Travel

`replayToSequence(session, n)` SHALL apply only events with sequence ≤ n; `replayToTurn(session, t)` only events with turn ≤ t.

#### Scenario: Replay to specific sequence

- **GIVEN** 50 events (sequences 0–49)
- **THEN** `replayToSequence(session, 25)` SHALL apply only sequence ≤ 25 and return that point's state

#### Scenario: Replay to specific turn

- **GIVEN** events spanning turns 1–5
- **THEN** `replayToTurn(session, 3)` SHALL apply only turn ≤ 3

### Requirement: Game Log Generation

`generateGameLog(session)` SHALL render each event as `[Turn N/Phase] HH:MM:SS: Description`. Movement, attack and destruction lines SHALL include the unit ID; unrecognized types render as their raw type string.

#### Scenario: Generate log with all event types

- **GIVEN** game_created, phase_changed, movement_declared, attack_declared, attack_resolved, damage_applied and unit_destroyed events
- **THEN** each SHALL produce `[Turn N/Phase] HH:MM:SS: Description`, with unit ID on movement, attack and destruction lines

#### Scenario: Unknown event types displayed as raw type

- **THEN** an unrecognized type SHALL render as its raw type string

### Requirement: Full Turn Orchestration Flow

A full turn SHALL compose: rollInitiative → declareMovement/lockMovement for all units → advancePhase → declareAttack/lockAttack for all units → resolveAllAttacks → checkAndQueueDamagePSRs → resolvePendingPSRs → advancePhase → (physical attacks) → advancePhase → resolveHeatPhase → advancePhase → advancePhase (End → next Initiative).

#### Scenario: Complete turn 1 with movement, attack, and heat

- **GIVEN** a started session, "mech-1" (Player) and "mech-2" (Opponent), turn 1, Initiative
- **WHEN** this sequence runs:
  1. `rollInitiative(session)` — InitiativeRolled
  2. `advancePhase` — to Movement
  3. `declareMovement` "mech-1" (Walk, 3 MP, 1 heat)
  4. `lockMovement("mech-1")`
  5. `declareMovement` "mech-2" (Walk, 4 MP, 1 heat)
  6. `lockMovement("mech-2")`
  7. `advancePhase` — to WeaponAttack
  8. `declareAttack` "mech-1" → "mech-2" with Medium Laser
  9. `lockAttack("mech-1")`
  10. `declareAttack` "mech-2" → "mech-1" with AC/5
  11. `lockAttack("mech-2")`
  12. `resolveAllAttacks` — AttackResolved + DamageApplied
  13. `checkAndQueueDamagePSRs` — PSRTriggered if 20+ damage
  14. `resolvePendingPSRs` — PSRResolved + UnitFell if failed
  15. `advancePhase` — to PhysicalAttack
  16. lock all units (no physical attacks)
  17. `advancePhase` — to Heat
  18. `resolveHeatPhase` — HeatGenerated + HeatDissipated
  19. `advancePhase` — to End
  20. `advancePhase` — to Initiative (turn 2)
- **THEN** the session SHALL be turn=2, phase=Initiative, with every turn event logged and state reflecting all cumulative damage, heat and status

#### Scenario: Multi-turn combat with unit destruction

- **GIVEN** "mech-2" damaged over turns 1-2, and in turn 3 "mech-1" destroys its center torso
- **THEN** UnitDestroyed SHALL be emitted for "mech-2" and later phases SHALL skip it for heat, PSR and movement
- **AND** `endGame` MAY be called with winner=Player once only one side survives

### Requirement: Combat Subsystem Integration Map

The session SHALL call combat subsystems through these explicit functions, never implicit coupling:

- to-hit-resolution `calculateToHit(attacker{gunnery, movementType, heat, damageModifiers}, target{movementType, hexesMoved, prone, immobile, partialCover}, rangeBracket, range)`
- spatial-combat-system `calculateFiringArc(attackerPosition, targetPosition, targetFacing)`
- to-hit-resolution `determineHitLocationFromRoll`
- damage-system `resolveDamage(targetDamageState, location, damage)` → `locationDamages`, `pilotDamage`, `unitDestroyed`, `destructionCause`
- critical-hit-resolution `resolveCriticalHits(unitId, location, criticalSlotManifest, componentDamage)`; `checkTACTrigger` and `processTAC`
- piloting-skill-rolls `resolveAllPSRs(pilotingSkill, pendingPSRs, componentDamage, pilotWounds)`
- fall-mechanics `resolveFall(tonnage, facing, height, d6Roller)`
- ammo tracking `isEnergyWeapon` (checked first), then `consumeAmmo`
- heat constants `ENGINE_HIT_HEAT` (5 per engine hit), `getShutdownTN`, `getAmmoExplosionTN`, `getPilotHeatDamage`

#### Scenario: To-hit integration via calculateToHit

- **THEN** computing to-hit SHALL call `calculateToHit` with attacker gunnery, movementType, heat, damageModifiers; target movementType, hexesMoved, prone, immobile, partialCover; rangeBracket; and range

#### Scenario: Firing arc integration via calculateFiringArc

- **THEN** a hit needing a location SHALL call `calculateFiringArc` with attacker position, target position and target facing

#### Scenario: Hit location integration via determineHitLocationFromRoll

- **THEN** the struck location SHALL come from `determineHitLocationFromRoll` given the arc and roll

#### Scenario: Damage pipeline integration via resolveDamage

- **THEN** applying damage SHALL call `resolveDamage` with the target's damage state, location and amount, returning locationDamages, pilotDamage, unitDestroyed and destructionCause

#### Scenario: Critical hit integration via resolveCriticalHits

- **GIVEN** structureDamage > 0 without destruction
- **THEN** `resolveCriticalHits` SHALL be called with unitId, location, critical slot manifest and component damage

#### Scenario: TAC integration via checkTACTrigger and processTAC

- **GIVEN** a location roll of 2
- **THEN** `checkTACTrigger` SHALL pick the TAC location and `processTAC` SHALL apply it if applicable

#### Scenario: PSR integration via resolveAllPSRs

- **GIVEN** pending PSRs and a functional gyro
- **THEN** `resolveAllPSRs` SHALL be called with piloting skill, pending PSRs, component damage and pilot wounds

#### Scenario: Fall integration via resolveFall

- **THEN** a failed PSR SHALL call `resolveFall` with tonnage, facing, height and a d6 roller

#### Scenario: Ammo integration via consumeAmmo and isEnergyWeapon

- **THEN** `isEnergyWeapon` SHALL be checked first and `consumeAmmo` called only for non-energy weapons

#### Scenario: Heat constants integration

- **THEN** engine heat SHALL use `ENGINE_HIT_HEAT` (5 per hit), and threshold checks SHALL use `getShutdownTN`, `getAmmoExplosionTN` and `getPilotHeatDamage`

### Requirement: Rolls Embedded on Randomness-Consuming Events

In networked matches every event whose resolution consumed dice SHALL carry the rolled values in `payload.rolls`, so mirrors and replays show the same outcome without re-rolling.

#### Scenario: InitiativeRolled carries rolls

- **GIVEN** the server rolls `(3,5)` for Player and `(2,4)` for Opponent
- **THEN** InitiativeRolled `payload.rolls` SHALL hold both sides' dice keyed by side, enough to reproduce the winner without more randomness

#### Scenario: AttackResolved carries all attack rolls

- **THEN** AttackResolved `payload.rolls` SHALL list, in rule-book resolution order, the attack roll, hit-location roll, cluster-hit roll (if any) and crit roll (if any)

#### Scenario: Deterministic events omit rolls

- **GIVEN** a deterministic event (e.g. `MovementLocked`, `PhaseChanged`, `GameEnded`) in a networked match
- **THEN** it MAY omit `payload.rolls` and absence SHALL NOT be an error

### Requirement: Hot-Seat Backward Compatibility

Non-networked local matches SHALL NOT require `payload.rolls`; existing Phase 1 event shapes stay valid.

#### Scenario: Local match event without rolls

- **GIVEN** a hot-seat session with no `hostPlayerId`
- **THEN** an attack event MAY include or omit `payload.rolls` and validation SHALL pass either way

### Requirement: Match Pause Events

The server SHALL author `match_paused` and `match_resumed` events in the session stream to record networked pause intervals.

#### Scenario: Match paused event shape

- **GIVEN** a networked match pausing for a pending seat
- **THEN** a `match_paused` event SHALL carry `pendingSeats: string[]` (slot ids) and `graceRemaining: number` (seconds), be persisted to the match store and broadcast to all connected clients

#### Scenario: Match resumed event shape

- **GIVEN** every pending seat has reconnected
- **THEN** a `match_resumed` event SHALL carry `pausedDurationMs: number`

### Requirement: Seat Fallback Events

Seat fallback decisions SHALL be recorded as session events so reports and spectators can reconstruct an AI replacement or forfeit.

#### Scenario: Seat replaced-by-AI event

- **GIVEN** the host chooses `'replace-with-ai'` for a timed-out seat
- **THEN** `{type: 'seat_replaced_by_ai', payload: {slotId, originalPlayerId, aiProfile}}` SHALL be appended and persisted before the bot produces intents

#### Scenario: Forfeit event

- **GIVEN** the host chooses `'forfeit-side'`
- **THEN** `{type: 'side_forfeited', payload: {slotId, originalPlayerId, forfeitedSide}}` SHALL be appended, immediately followed in the same tick by `GameEnded {reason: 'forfeit'}`

### Requirement: Skirmish Launch Configuration

`ISkirmishLaunchConfig` SHALL fully describe a 2v2 BattleMech skirmish, and `preBattleSessionBuilder.buildFromSkirmishConfig(config)` SHALL build an `InteractiveSession` from it. Every unit needs a pilot; map radius SHALL be in `{5, 8, 12, 17}`.

#### Scenario: Valid skirmish config launches a session

- **GIVEN** two pilot-assigned units per side, radius in `{5, 8, 12, 17}` and a terrain preset id
- **THEN** the builder SHALL return an `InteractiveSession` in `GameStatus.Setup` with those four units and pilots and the configured radius and terrain

#### Scenario: Missing pilot blocks launch

- **GIVEN** a unit with no pilot
- **THEN** the builder SHALL throw `"Pilot required for unit <designation>"` and create no session

#### Scenario: Unsupported radius rejected

- **GIVEN** `mapRadius = 3`
- **THEN** pre-launch validation SHALL fail with `"Map radius 3 not in supported set {5, 8, 12, 17}"`

### Requirement: Deployment Zone Derivation

Per-side deployment zones SHALL be derived at launch from map radius and terrain preset so UI and engine agree on starting hexes.

#### Scenario: Opposing-edge deployment zones for Open preset

- **GIVEN** preset `"Open"`, radius 8
- **THEN** the Player zone SHALL be a contiguous band on the western edge, the Opponent zone its mirror on the eastern edge, and no hex SHALL be in both

#### Scenario: Deployment zones scale with radius

- **GIVEN** the same preset at radius 5 and 17
- **THEN** absolute hex counts SHALL differ while bands stay on the same edges

### Requirement: Encounter Launch Status Transition

Building a skirmish session from an encounter SHALL move it from `ready` to `launched` and store the new session id on it.

#### Scenario: Successful launch updates encounter

- **GIVEN** a `ready` encounter with a valid `ISkirmishLaunchConfig`
- **WHEN** the launch handshake succeeds
- **THEN** status SHALL be `launched` and `sessionId` SHALL equal the new session id

#### Scenario: Launch of already-launched encounter rejected

- **GIVEN** a `launched` encounter
- **THEN** the handshake SHALL reject with `"Encounter already launched"` and create no session

### Requirement: Pre-Battle Force Change Callback

The pre-battle configuration handshake SHALL accept optional `onForcesChange`, fired with `{player: IForceConfig, opponent: IForceConfig}` whenever either side's composition changes (add/remove unit, swap pilot, rename force), so `ForceComparisonPanel` can re-derive without polling. Non-force changes SHALL NOT fire it, and omitting it SHALL NOT affect launch.

#### Scenario: Callback fires on unit addition

- **GIVEN** a subscribed session where the player has one mech
- **WHEN** the player adds a second
- **THEN** `onForcesChange` SHALL fire once with `{player: IForceConfig, opponent: IForceConfig}` and the player config SHALL include both mechs

#### Scenario: Callback fires on pilot swap

- **WHEN** the player swaps mech A's pilot
- **THEN** `onForcesChange` SHALL fire with the updated `IForceConfig`

#### Scenario: Callback fires on unit removal

- **GIVEN** two mechs per side
- **WHEN** the player removes one
- **THEN** `onForcesChange` SHALL fire with the reduced `IForceConfig`

#### Scenario: Callback not invoked for unrelated changes

- **WHEN** the player changes map radius
- **THEN** `onForcesChange` SHALL NOT fire

#### Scenario: Callback omission does not affect launch

- **GIVEN** no `onForcesChange`
- **THEN** configuring forces and launching SHALL work without exception

### Requirement: Force Config Stability

Configs passed to `onForcesChange` SHALL be immutable snapshots; mutating them SHALL NOT affect session state.

#### Scenario: Mutation of snapshot does not affect session

- **WHEN** a consumer mutates a received `player` config
- **THEN** internal session state SHALL be unchanged and the next emission SHALL reflect true session state

#### Scenario: Deep-equal snapshots across emissions

- **GIVEN** two emissions with no force change between them (triggered via another subscriber path)
- **THEN** the snapshots SHALL be deeply equal

### Requirement: Session Rehydration Factory

`InteractiveSession.fromMatchLog(matchId)` SHALL rebuild an `IGameSession` from its persisted log.

#### Scenario: Factory rebuilds session from log

- **GIVEN** a 40-event log for `matchId='sess_abc'`
- **THEN** `fromMatchLog('sess_abc')` SHALL return 40 events, `currentState` equal to `deriveState` over them, and `id` equal to the log's `matchId`

#### Scenario: Factory throws on unknown match id

- **GIVEN** no log for `matchId='sess_unknown'`
- **THEN** it SHALL throw `"Match log not found"`

### Requirement: Non-Authoritative Local Match Status

A UI-only `localMatchStatus`, separate from authoritative `status`, SHALL represent peer-pending windows in networked matches. It is never persisted.

#### Scenario: Local status distinct from session status

- **GIVEN** a live networked match with `currentState.status = GameStatus.Active`
- **WHEN** the guest disconnects
- **THEN** the host's `localMatchStatus` SHALL be `'guestPending'` while `currentState.status` stays `GameStatus.Active`

#### Scenario: Local status not persisted to event log

- **GIVEN** the host is `'guestPending'`
- **THEN** no event SHALL record it and replay on a fresh client SHALL NOT reproduce it

### Requirement: Host-Authoritative Networked Sessions

In networked mode exactly one peer SHALL host the authoritative session; other peers run mirrors that apply events from the peer channel.

#### Scenario: Host session owns the engine

- **GIVEN** `hostPeerId=P1`, `guestPeerId=P2`
- **THEN** only the peer with `localPeerId === hostPeerId` SHALL run phase resolvers, dice and damage pipelines; the guest engine SHALL only apply received events

#### Scenario: Intent-mediated guest actions

- **WHEN** a guest commits a move
- **THEN** it SHALL send an `IGameIntent` on the peer channel instead of appending locally, and the host SHALL validate it and append the event on success

### Requirement: Abort End Condition

`GameEnded` SHALL accept `reason: 'aborted'` for networked sessions ended by host disconnect or equivalent fatal transport failure.

#### Scenario: Aborted reason accepted

- **GIVEN** a networked match whose host disconnected
- **WHEN** the guest appends `GameEnded {winner: 'draw', reason: 'aborted'}`
- **THEN** it SHALL be accepted and status SHALL become `GameStatus.Completed`

#### Scenario: Aborted session blocks further appends

- **THEN** any later `appendEvent` on an aborted session SHALL throw `"Game is not active"`

### Requirement: Peer Ownership on Session

Networked sessions SHALL record peer ownership so engines and UI can tell authoritative from mirror participants.

#### Scenario: Session carries host and guest peer ids

- **THEN** a networked 1v1 session SHALL carry `hostPeerId: string`, `guestPeerId: string | null` (null until the guest joins) and `sideOwners: Record<GameSide, string>` mapping each side to its controlling peer

#### Scenario: Local session has no peer ownership

- **THEN** a hot-seat session SHALL have `hostPeerId` and `guestPeerId` both `null` and `sideOwners` `null` or empty

### Requirement: Session Creation from Peer-Sourced Loadouts

Session creation SHALL accept one side's loadout from a remote peer's vault, so networked matches start without pre-exporting units.

#### Scenario: Create session with host + guest loadouts

- **GIVEN** a completed 1v1 lobby with `hostLoadout` and `guestLoadout`
- **WHEN** the host creates the session with `{hostLoadout, guestLoadout, mapConfig, hostPeerId, guestPeerId}`
- **THEN** it SHALL contain units from both loadouts, `sideOwners[GameSide.Player]` = `hostPeerId`, `sideOwners[GameSide.Opponent]` = `guestPeerId`
- **AND** `GameCreated` SHALL reference the guest's units though the host's vault does not own them

#### Scenario: Guest units are not imported to host vault

- **THEN** after creation the guest's units SHALL NOT appear in the host's vault and SHALL exist only in the live session's event log

### Requirement: Match Id Propagation From Lobby

The lobby's `matchId` SHALL be the definitive session id so both peers reach the same session URL without side coordination.

#### Scenario: Both peers navigate via shared matchId

- **GIVEN** the lobby now has `matchId: 'sess_abc123'`
- **THEN** the guest SHALL navigate to `/gameplay/games/sess_abc123` and both `InteractiveSession`s SHALL use that id

### Requirement: Session Carries Campaign Linkage

An encounter-launched `IGameSession` SHALL carry `encounterId` in its config; a contract-generated encounter SHALL also carry `contractId` and `scenarioId` (otherwise `null`).

#### Scenario: Contract-launched session has full linkage

- **GIVEN** contract C, generated scenario S, encounter E
- **WHEN** `EncounterService.launchEncounter(E)` returns session G
- **THEN** G's config SHALL include `encounterId = E.id`, `contractId = C.id`, `scenarioId = S.id`

#### Scenario: Standalone encounter has encounter id only

- **GIVEN** an encounter without a contract
- **THEN** G's config SHALL include `encounterId = E.id` with `contractId` and `scenarioId` `null`

### Requirement: Session Publishes Outcome Ready Event

On completion, `InteractiveSession` SHALL publish `CombatOutcomeReady` with session id, match id and derived `ICombatOutcome`, unless suppressed or already acknowledged by its publication journal. Publication status SHALL come from that journal, not a separate boolean. At least one nonthrowing synchronous subscriber means consumed; no subscribers, or all throwing, leaves it pending. Every swallowed subscriber exception SHALL be logged and SHALL NOT propagate out of the engine.

#### Scenario: Event published on completion

- **WHEN** an active session's completion handler runs
- **THEN** `CombatOutcomeReady` with the full `ICombatOutcome` SHALL be published on the session bus and the outcome SHALL be POSTed to `/api/matches`

#### Scenario: Throwing subscriber remains retryable

- **GIVEN** the only listener throws
- **THEN** the exception SHALL be caught and logged without leaving the engine, and publication SHALL stay pending for retry

#### Scenario: New completion is consumed

- **WHEN** at least one subscriber consumes a new outcome
- **THEN** the session SHALL acknowledge its terminal-event journal entry, queue durable acknowledgement, and never publish it again on later finalization

#### Scenario: No consumer or every consumer fails

- **THEN** the journal SHALL stay pending and allow a later retry

#### Scenario: Pending completion recovers

- **GIVEN** a completed log with a pending publication record
- **WHEN** production cold recovery runs with a consumer
- **THEN** the outcome SHALL be delivered and acknowledged

#### Scenario: Acknowledged completion recovers

- **GIVEN** a completed log with an acknowledged record
- **THEN** recovery SHALL derive the outcome on request without republishing

#### Scenario: Historical completed log has no receipt

- **GIVEN** a completed historical log with no publication receipt
- **THEN** recovery SHALL treat it as acknowledged and SHALL NOT republish

#### Scenario: Reentrant subscriber

- **WHEN** a subscriber requests the outcome during publication
- **THEN** the session SHALL derive it without recursive publication

#### Scenario: Scratch decision session

- **WHEN** a suppressed scratch session completes
- **THEN** it SHALL finalize without bus publication or durable acknowledgement of the live session

#### Scenario: Crash after delivery

- **WHEN** a crash occurs after consumption but before acknowledgement persists
- **THEN** recovery MAY deliver again, and consumers needing unique effects SHALL deduplicate by match identity or durable receipt

### Requirement: Campaign Store Enqueues Outcomes

The campaign store SHALL subscribe to `CombatOutcomeReady` and append each outcome to `campaign.pendingBattleOutcomes`, ignoring duplicates by `matchId`.

#### Scenario: New outcome appended

- **GIVEN** an empty queue and outcome O
- **THEN** `pendingBattleOutcomes` SHALL equal `[O]`

#### Scenario: Duplicate outcome ignored

- **GIVEN** the queue already holds O by matchId
- **THEN** another event with the same matchId SHALL leave the queue unchanged

### Requirement: Day Advancement Applies Pending Outcomes

Day advancement SHALL drain `campaign.pendingBattleOutcomes` through `postBattleProcessor`, `salvageProcessor` and `repairQueueBuilderProcessor`, in that order, before any other day processor.

#### Scenario: Processors execute in required order

- **GIVEN** `pendingBattleOutcomes = [O1]`
- **THEN** `postBattleProcessor(O1)`, `salvageProcessor(O1)` and `repairQueueBuilderProcessor(O1)` SHALL run in that order, all before `contractProcessor`, `healingProcessor` and `maintenanceProcessor`

#### Scenario: Drained outcomes move to processedBattleIds

- **GIVEN** O1 (matchId M) processed successfully by all three
- **THEN** O1 SHALL leave `pendingBattleOutcomes` and `M` SHALL be appended to `campaign.processedBattleIds`

### Requirement: Force-Deletion Cascade to Encounter References

Deleting a force SHALL clear its references in `encounters` inside the same SQLite transaction as `ForceRepository.deleteForce`: NULL the matching `player_force_json`/`opponent_force_json` and run `recalculateStatus` for each affected encounter, so it drops to `Draft` atomically, subject to the **Encounter Status Lifecycle** requirement (`Launched` demotes only when both forces are now `null`; `Completed` never demotes).

Wiring: `src/services/forces/ForceRepository.cascade.ts` exports `setEncounterCascadeHook(hook)` and `invokeEncounterCascadeHook(forceId)`; the encounter repository singleton factory registers itself on first creation. This avoids a circular import (`EncounterService` already imports `ForceRepository`).

If any cascade UPDATE throws, the transaction MUST roll back and the force row MUST remain. The cascade MUST NOT delete encounter rows; encounter deletion stays a separate user action. Affected encounters SHALL be processed serially (`for...of` or batched single-statement UPDATEs, never `forEach`, which is not async-safe with TypeORM/better-sqlite3).

#### Scenario: Single encounter affected

- **GIVEN** force `F` and encounter `E` whose `player_force_json` references `F`
- **WHEN** `ForceRepository.deleteForce(F)` is called
- **THEN** the transaction SHALL run `DELETE FROM forces WHERE id = F`, then an UPDATE NULLing `E.player_force_json`, and `recalculateStatus(E.id)` inside the same transaction
- **AND** after commit `getForceById(F)` SHALL be `null`, `getEncounterById(E.id).playerForce` `null`, and its status `EncounterStatus.Draft`

#### Scenario: Multiple encounters affected in one transaction

- **GIVEN** `F` is player force of `E1`, opponent force of `E2`, and both on `E3`
- **THEN** one transaction SHALL NULL each matching `_force_json` slot and recompute all three statuses, and `getForceById(F)` SHALL be `null`

#### Scenario: Cascade rollback on UPDATE failure

- **GIVEN** `E.player_force_json` references `F` and the cascade UPDATE is injected to throw mid-transaction
- **THEN** the transaction SHALL roll back, `getForceById(F)` SHALL return the original force, and `getEncounterById(E.id).playerForce.forceId` SHALL still equal `F`

#### Scenario: No registered hook does not block force deletion

- **GIVEN** the `EncounterRepository` singleton is not yet initialised (cold start)
- **THEN** the cascade SHALL be skipped, the deletion SHALL commit, and existing references to `F` SHALL remain on disk for the hydration safety net

#### Scenario: No referencing encounters

- **GIVEN** no encounter references `F`
- **THEN** zero UPDATEs SHALL run against `encounters` and deletion SHALL commit normally

### Requirement: Hydration-Boundary Orphaned Reference Replacement

As a safety net for orphans the cascade misses (raw SQL inserts, bugs, legacy rows), `EncounterService.hydrateEncounter` SHALL return `null` for `playerForce`/`opponentForce` whenever `ForceRepository.getForceById` returns `null` for the stored `forceId`, and SHALL `logger.warn` once per `<encounterId>:<forceId>:<side>` per process. `resetEncounterService()` SHALL clear that dedup Set.

#### Scenario: Player force unresolvable returns null

- **GIVEN** `E.player_force_json` references `F` and `getForceById(F)` returns `null`
- **WHEN** `EncounterService.getEncounter(E.id)` is called
- **THEN** `playerForce` SHALL be `null`, `opponentForce` SHALL resolve as it otherwise would, and `logger.warn` SHALL fire once with `encounterId`, `forceId` and `side: 'player'`

#### Scenario: Warn dedup across reads

- **WHEN** `getEncounter(E.id)` is called twice in one process
- **THEN** `logger.warn` SHALL fire exactly once in total

#### Scenario: Reset clears dedup Set

- **GIVEN** `E` already warned for `F`
- **WHEN** `resetEncounterService()` runs and `getEncounter(E.id)` is called again
- **THEN** `logger.warn` SHALL fire again with the same keys

### Requirement: Encounter Game Event Log Persistence

When an encounter session launched via `EncounterService.launchEncounter` reaches a terminal state (winner / draw / aborted), the system SHALL write its log to `simulation-reports/encounter/<gameId>.jsonl` and append an `IEncounterReplayManifestEntry` to `simulation-reports/replay-index.json`. The client SHALL persist through `POST /api/replay-library/encounter` (Node-side write). The pipeline at `packages/server/src/replay-library/persistEncounterGame.ts` (Node-only) SHALL mirror `packages/server/src/replay-library/persistQuickGame.ts` line for line: the same three-gate `shouldPersistToDisk` guard, boundary post-stamp via `stampEncounterReplaySource`, NDJSON write, then `appendManifestEntry`.

The post-stamp SHALL set `ReplaySource.Encounter` only on events whose `replaySource` is `undefined`; explicit values are preserved.

The route SHALL dedup via `readReplayIndex` and an `id` set: a duplicate `gameId` returns HTTP 200 `{ persisted: false, alreadyPersisted: true, manifestEntry: <built fresh>, path: 'encounter/<gameId>.jsonl' }`. It SHALL return HTTP 405 for non-POST, HTTP 400 with `BAD_GAME_ID`, `BAD_BODY` or `BAD_WINNER` on validation failure, and HTTP 500 when `persistEncounterGame` throws.

#### Scenario: Persist on encounter terminal state

- **GIVEN** encounter `E` launched via `launchEncounter(E.id)` as `gameSessionId='session-77'`, with `E.playerForce` `forceName='Alpha Lance'`, `totalBV=4500`, `unitCount=4` at launch
- **WHEN** the session reaches terminal state
- **THEN** `POST /api/replay-library/encounter` SHALL be called with `gameId='session-77'`, `encounterId=E.id`, `encounterName=E.name`, `playerForceSummary='Alpha Lance (4500 BV, 4 units)'`
- **AND** `simulation-reports/encounter/session-77.jsonl` SHALL exist after the call, and the manifest entry SHALL have `replaySource: 'encounter'`

#### Scenario: ReplaySource post-stamp at persist boundary

- **GIVEN** events without `replaySource`
- **THEN** every written event SHALL carry `replaySource: ReplaySource.Encounter`

#### Scenario: Explicit non-Encounter ReplaySource preserved

- **GIVEN** an event already stamped `replaySource: ReplaySource.Campaign` (hypothetical pre-stamping emitter)
- **THEN** that value SHALL be preserved; only `undefined` slots get `ReplaySource.Encounter`

#### Scenario: Dedup guard rejects duplicate gameId

- **GIVEN** the index already has `gameId='session-77'`
- **WHEN** the route is called again with it
- **THEN** it SHALL return HTTP 200 `{ persisted: false, alreadyPersisted: true, manifestEntry: <entry>, path: 'encounter/session-77.jsonl' }`, write no second file and add no duplicate entry

#### Scenario: API route validates body shape

- **GIVEN** `gameId: 'foo/../bar'` (regex mismatch)
- **THEN** the route SHALL return HTTP 400 with error code `BAD_GAME_ID`

#### Scenario: API route rejects non-POST methods

- **THEN** `GET /api/replay-library/encounter` SHALL return HTTP 405

#### Scenario: persistEncounterGame throw bubbles to 500

- **GIVEN** `persistEncounterGame` is injected to throw
- **THEN** the route SHALL return HTTP 500 with error code `PERSIST_FAILED`

### Requirement: Encounter Metadata in GameCreated Event Payload

Encounter-launch `GameCreated` SHALL carry an `encounterMeta: IEncounterMeta` snapshot so the replay-library backfill can rebuild the manifest from the log alone. `IGameCreatedPayload.encounterMeta` is optional; non-encounter sessions (swarm CLI, hot-seat quick games, raw `createGameSession`) leave it unset. `EncounterService.launchEncounter` SHALL stamp it per the encounter-system **Encounter Launch Snapshot Metadata** requirement. `IEncounterMeta`:

- `encounterId: string`: source encounter row id
- `encounterName: string`: name at launch
- `templateType: string | null`: null for custom encounters
- `playerForceSummary: string`: pre-rendered player descriptor
- `opponentSummary: string`: pre-rendered opponent descriptor

#### Scenario: Launch stamps encounterMeta on GameCreated payload

- **GIVEN** encounter `id='encounter-abc'`, `name='Foothold Strike'`, `template=ScenarioTemplateType.Skirmish`
- **WHEN** `EncounterService.launchEncounter(E.id)` is called
- **THEN** the session's first event SHALL be `GameCreated` with `payload.encounterMeta` defined, `encounterId='encounter-abc'`, `encounterName='Foothold Strike'`, `templateType='skirmish'`

#### Scenario: Non-encounter session has no encounterMeta

- **THEN** a quick-game `GameCreated` SHALL have `payload.encounterMeta` `undefined`

#### Scenario: Backfill scan recovers metadata from GameCreated

- **GIVEN** `simulation-reports/encounter/session-77.jsonl` whose `GameCreated` has `encounterMeta`
- **THEN** the backfill entry SHALL get all five encounter fields from that event without calling `EncounterRepository.getEncounterById`

### Requirement: Browser-Side Encounter Persist Hook

The live viewer at `src/pages/gameplay/games/[id].tsx` SHALL guard the encounter-persist call against remount double-fire with the same `useRef`+`useEffect` pattern `QuickGameResults` uses. Only sessions whose `GameCreated` carries `payload.encounterMeta` SHALL trigger it; quick-game and skirmish-direct sessions SHALL NOT (they have their own pipelines or are intentionally unpersisted). Body-shape derivation SHALL live in `src/components/encounter/persistEncounterFromSession.ts` so unit tests can pin it without mounting the page.

#### Scenario: Encounter session triggers persist exactly once

- **GIVEN** `/gameplay/games/<encounterGameSessionId>` whose `GameCreated` has `encounterMeta`
- **WHEN** the session reaches terminal state
- **THEN** `POST /api/replay-library/encounter` SHALL be called exactly once

#### Scenario: Component remount does not re-persist

- **GIVEN** the persist call already fired
- **WHEN** the component remounts and the effect re-runs
- **THEN** the `useRef` guard SHALL short-circuit and no second POST SHALL be sent

#### Scenario: Quick-game session does not trigger encounter persist

- **GIVEN** a quick-game session whose `GameCreated` lacks `encounterMeta`
- **THEN** the encounter hook SHALL NOT fire and the quick-game pipeline SHALL run via its own effect

#### Scenario: Persist failure logs but does not crash the page

- **GIVEN** a non-OK response (network error, server 500)
- **THEN** the error SHALL go to `logger.warn` and the page SHALL stay mounted and interactive

### Requirement: Tactical Phase Queue Projection

The session SHALL expose a UI-safe projection of phase, round, initiative order, active side, active unit, unresolved units and blockers.

#### Scenario: Movement phase projection lists unresolved units

- **GIVEN** Movement phase
- **THEN** the projection SHALL include round, phase, active side, active unit id when any, and every unit still needing movement or a legal skip

#### Scenario: Phase blocker names unresolved work

- **GIVEN** a player tries to advance with required actions outstanding
- **THEN** the projection SHALL include blockers naming unit id, side, phase and missing action type

### Requirement: Activation Focus Requests

The session SHALL expose focus requests for active-unit changes without coupling camera movement to engine logic.

#### Scenario: Active unit emits focus request

- **GIVEN** auto-center on activation is enabled
- **WHEN** the active unit changes
- **THEN** the session/UI adapter SHALL expose a focus request with unit id and axial coordinate, and the map camera SHALL decide whether and how to animate

#### Scenario: Replay focus follows cursor

- **GIVEN** the replay cursor enters an event changing active unit or phase
- **THEN** focus request state SHALL follow the replay cursor and no live session command SHALL be enabled by it

### Requirement: Interactive Session Terrain Ownership

The interactive session SHALL own and expose the battle's canonical combat grid. Its initial `GameCreated` SHALL carry non-default terrain/elevation in `payload.hexTerrain` so recovery can rebuild the grid from the log.

#### Scenario: Session seed carries configured grid terrain

- **GIVEN** `GameEngine` created with a configured `IHexGrid`
- **WHEN** `createInteractiveSession()` is called
- **THEN** `GameCreated` `payload.hexTerrain` SHALL include the grid's non-default terrain and elevation, omitting flat clear hexes

#### Scenario: Recovery combines initial terrain with later overrides

- **GIVEN** a persisted session with initial terrain in `GameCreated` and later `TerrainChanged` overrides
- **WHEN** `InteractiveSession.fromSession()` or `fromSessionAsync()` rebuilds it
- **THEN** `getGrid()` SHALL include the initial seed plus the later overrides

### Requirement: Match-Log Divergence Is Observable

`InteractiveSession` SHALL set a tracked match-log divergence flag, exposed by an accessor, whenever an async append to the recoverable match log fails, in addition to existing divergence telemetry, so callers detect desync before a failed rebuild. The flag defaults to healthy. A failed append SHALL NOT throw out of the triggering action.

#### Scenario: Failed match-log append flips the divergence flag

- **GIVEN** match-log persistence injected to reject an `appendEvent` write
- **WHEN** an action's match-log write rejects
- **THEN** the accessor SHALL report diverged, the existing telemetry SHALL also report it, and the action SHALL complete without throwing

#### Scenario: Healthy session reports no divergence

- **GIVEN** no failed appends
- **THEN** the accessor SHALL report healthy / undiverged

### Requirement: Interactive Session Recovery on Load

For a real (non-`'demo'`) id, the client loader SHALL rebuild a live, drivable `InteractiveSession` from the persisted log using the same `hydrateGameSessionFromEvents` + `InteractiveSession.fromSessionAsync` sequence as server `MatchRecovery.rebuildSessionFromEvents`, and adopt it so it is indistinguishable from a fresh launch. It SHALL distinguish not-found (no log) from corrupt (log exists but cannot be rebuilt), and SHALL NOT fall back to the demo session on a corrupt log.

#### Scenario: Real id with persisted log recovers a drivable session

- **GIVEN** `sess_abc` with a persisted client match log and a fresh store with no in-memory session
- **WHEN** `loadSession('sess_abc')` is called
- **THEN** the loader SHALL rebuild via `fromSessionAsync` and adopt it, with `state.interactiveSession` set and `state.error` `null`
- **AND** recovered `currentState` (status, turn, phase, board, per-unit damage and heat) SHALL equal `deriveState` over the full log
- **AND** the session SHALL accept a subsequent move or attack

#### Scenario: Demo id keeps its existing fast-path

- **THEN** `loadSession('demo')` SHALL create the demo session as before without consulting the match-log store

#### Scenario: Already-loaded session is idempotent

- **GIVEN** the requested id is already the in-memory session
- **THEN** `loadSession(id)` SHALL short-circuit with `isLoading=false`, `error=null`, without reading the store or rebuilding

#### Scenario: Unknown id surfaces a precise not-found error

- **GIVEN** an id with no persisted log (e.g. stale or mistyped deep link)
- **THEN** `state.error` SHALL say precisely that the match was not found or already cleared, not the legacy blanket `"Session not found"`

#### Scenario: Corrupt log does not fall back to demo

- **GIVEN** a non-empty log that cannot be rebuilt (missing `GameCreated` or malformed)
- **THEN** the loader SHALL surface a distinct corrupt-log error and SHALL NOT substitute a demo session

#### Scenario: IndexedDB unavailable fails gracefully

- **GIVEN** the store rejects with `MatchLogStorageUnavailableError` (e.g. private-mode or quota-blocked storage)
- **THEN** the loader SHALL set a non-crashing "could not be recovered" error and the app SHALL stay usable with no unhandled rejection

### Requirement: Encounter CRUD via API Routes

The encounter store SHALL perform CRUD through API routes and keep local state. Each successful mutation SHALL call `loadEncounters()` to refresh the list.

#### Scenario: Load all encounters

- **WHEN** `loadEncounters()` is called
- **THEN** it SHALL GET `/api/encounters`, set `encounters` to the returned `IEncounter[]` and set `isLoading` false

#### Scenario: Create a new encounter

- **WHEN** `createEncounter(input)` is called with valid `ICreateEncounterInput`
- **THEN** it SHALL POST the input as JSON to `/api/encounters`, refresh, and return the new encounter ID from the response

#### Scenario: Update an encounter

- **WHEN** `updateEncounter(id, input)` is called with `IUpdateEncounterInput`
- **THEN** it SHALL PATCH `/api/encounters/{id}` with the input as JSON, refresh, and return true

#### Scenario: Delete an encounter

- **WHEN** `deleteEncounter(id)` is called
- **THEN** it SHALL DELETE `/api/encounters/{id}`; on success set `selectedEncounterId` null if that encounter was selected, refresh, and return true

### Requirement: Encounter Selection and Retrieval

The store SHALL track `selectedEncounterId` and look encounters up from `encounters`.

#### Scenario: Select an encounter

- **THEN** `selectEncounter(id)` SHALL set `selectedEncounterId` to id

#### Scenario: Get selected encounter

- **THEN** `getSelectedEncounter()` SHALL return the matching `IEncounter`, or null when nothing is selected

#### Scenario: Get encounter by ID

- **THEN** `getEncounter(id)` SHALL return the matching `IEncounter`, or undefined if absent

### Requirement: Force Assignment

Force assignment calls SHALL refresh via `loadEncounters()` and return true on success.

#### Scenario: Set player force

- **THEN** `setPlayerForce(encounterId, forceId)` SHALL PUT `{forceId}` to `/api/encounters/{encounterId}/player-force`

#### Scenario: Set opponent force

- **THEN** `setOpponentForce(encounterId, forceId)` SHALL PUT `{forceId}` to `/api/encounters/{encounterId}/opponent-force`

#### Scenario: Clear opponent force

- **THEN** `clearOpponentForce(encounterId)` SHALL DELETE `/api/encounters/{encounterId}/opponent-force`

### Requirement: Template Application

The store SHALL apply scenario templates to encounters.

#### Scenario: Apply a scenario template

- **WHEN** `applyTemplate(encounterId, template)` is called with a `ScenarioTemplateType`
- **THEN** it SHALL PUT `{template}` to `/api/encounters/{encounterId}/template`, refresh on success, and return true

### Requirement: Encounter Validation

The store SHALL validate encounters and cache results in the `validations` Map keyed by encounter ID.

#### Scenario: Validate an encounter

- **WHEN** `validateEncounter(id)` is called
- **THEN** it SHALL GET `/api/encounters/{id}/validate`, store the `IEncounterValidationResult` in `validations` under id, and return it

#### Scenario: Validation cache lookup

- **THEN** reading `validations` by a validated encounter ID SHALL return the cached result

### Requirement: Encounter Launch

`launchEncounter(id)` SHALL POST `/api/encounters/{id}/launch` and return the resulting `gameSessionId`.

#### Scenario: Launch an encounter

- **THEN** on success it SHALL refresh via `loadEncounters()` and return the response `gameSessionId`

#### Scenario: Launch fails validation

- **GIVEN** an encounter failing validation
- **THEN** the API SHALL return success=false with a message, the store SHALL set `error` to it and return null

### Requirement: Encounter Cloning

The store SHALL clone encounters under a new name.

#### Scenario: Clone an encounter

- **WHEN** `cloneEncounter(id, newName)` is called
- **THEN** it SHALL POST `{newName}` to `/api/encounters/{id}/clone`, refresh, and return the new encounter ID

### Requirement: Filtering and Search

`setStatusFilter(status)` (an `EncounterStatus` or `'all'`) and `setSearchQuery(query)` SHALL set `statusFilter` and `searchQuery`. `getFilteredEncounters()` SHALL apply the status filter (none for `'all'`) and a case-insensitive search over name, description, `playerForce.forceName` and `opponentForce.forceName`.

#### Scenario: Set status filter

- **THEN** `setStatusFilter(status)` SHALL set `statusFilter`

#### Scenario: Set search query

- **THEN** `setSearchQuery(query)` SHALL set `searchQuery`

#### Scenario: Get filtered encounters

- **GIVEN** filter `EncounterStatus.Ready` and query "test"
- **THEN** only Ready encounters whose name, description, playerForce.forceName or opponentForce.forceName contains "test" (case-insensitive) SHALL be returned

#### Scenario: Get all encounters when filter is 'all'

- **THEN** with `'all'` no status filter SHALL apply, but search filtering SHALL still apply

### Requirement: Error Handling

The store SHALL capture and expose API errors.

#### Scenario: API error during load

- **GIVEN** a non-OK response to `loadEncounters()`
- **THEN** `error` SHALL hold the message and `isLoading` SHALL be false

#### Scenario: Clear error

- **THEN** `clearError()` SHALL set `error` to null

### Requirement: Session State Management

The gameplay store SHALL hold `IGameSession` state and load sessions.

#### Scenario: Load a session by ID

- **WHEN** `loadSession(sessionId)` is called
- **THEN** reuse a matching loaded session. Otherwise set `isLoading` while creating `"demo"` or following Interactive Session Recovery on Load for a real ID. Success SHALL set `session` and clear loading and error state.

#### Scenario: Set session directly

- **THEN** `setSession(session)` SHALL set `session`, `isLoading` false and `error` null

#### Scenario: Create demo session

- **WHEN** `createDemoSession()` is called
- **THEN** the session SHALL come from the `createDemoSession()` fixture, with `unitWeapons` from `createDemoWeapons()`, `maxArmor` from `createDemoMaxArmor()`, `maxStructure` from `createDemoMaxStructure()`, `pilotNames` from `createDemoPilotNames()`, `heatSinks` from `createDemoHeatSinks()`, and `isLoading` false

### Requirement: Interactive Session Management

The store SHALL hold `InteractiveSession` state for player-controlled play.

#### Scenario: Set interactive session

- **WHEN** `setInteractiveSession(interactiveSession)` is called
- **THEN** `session` = `interactiveSession.getSession()`, `interactiveSession` = the object, `interactivePhase` = `InteractivePhase.SelectUnit`, `spectatorMode` = null, `isLoading` = false

#### Scenario: Set spectator mode

- **WHEN** `setSpectatorMode(interactiveSession, spectatorMode)` is called
- **THEN** `session` = `interactiveSession.getSession()`, `interactiveSession` = the object, `interactivePhase` = `InteractivePhase.AITurn`, `spectatorMode` = the config, `isLoading` = false

### Requirement: UI State Management

The store SHALL hold `IGameplayUIState` (selected unit, target, queued weapons).

#### Scenario: Select a unit

- **THEN** `selectUnit(unitId)` SHALL set `ui.selectedUnitId`

#### Scenario: Set target unit

- **THEN** `setTarget(unitId)` SHALL set `ui.targetUnitId`

#### Scenario: Select weapon for attack

- **THEN** `selectWeapon(weaponId)` SHALL immutably toggle the weapon in `ui.queuedWeaponIds` (remove if present, add if absent)

#### Scenario: Clear queued weapons

- **THEN** `handleAction('clear')` SHALL set `ui.queuedWeaponIds` to []

### Requirement: Interactive Movement

The store SHALL manage interactive movement selection and execution.

#### Scenario: Select unit for movement

- **WHEN** `selectUnitForMovement(unitId)` is called
- **THEN** it SHALL call `interactiveSession.getAvailableActions(unitId)`, set `ui.selectedUnitId`, set `interactivePhase` to `InteractivePhase.SelectMovement` and set `validMovementHexes` from the available moves

#### Scenario: Move unit to target hex

- **WHEN** `moveUnit(unitId, targetHex)` is called
- **THEN** it SHALL call `interactiveSession.applyMovement(unitId, targetHex, Facing.North, MovementType.Walk)`, set `session` to `interactiveSession.getSession()`, set `interactivePhase` to `InteractivePhase.SelectUnit`, clear `validMovementHexes` and set `ui.selectedUnitId` null

### Requirement: Interactive Combat

The store SHALL manage interactive target selection and weapon fire.

#### Scenario: Select attack target

- **GIVEN** a selected attacker
- **WHEN** `selectAttackTarget(targetUnitId)` is called
- **THEN** attacker and target states SHALL come from `interactiveSession.getState()`, a base hit chance SHALL be computed (58% for gunnery 4), and `ui.targetUnitId`, `interactivePhase` = `InteractivePhase.SelectWeapons` and `hitChance` SHALL be set

#### Scenario: Fire weapons at target

- **GIVEN** selected unit, target and queued weapons
- **WHEN** `fireWeapons()` is called
- **THEN** it SHALL call `interactiveSession.applyAttack(selectedUnitId, targetUnitId, weaponIds)`, set `interactivePhase` to `GameOver` if the game is over else `SelectUnit`, and clear `validTargetIds`, `hitChance`, `selectedUnitId`, `targetUnitId` and `queuedWeaponIds`

### Requirement: AI Turn Execution

The store SHALL execute AI turns for the opponent side.

#### Scenario: Run AI turn

- **GIVEN** an interactive session in Movement
- **WHEN** `runAITurn()` is called
- **THEN** in order: `interactivePhase` = `InteractivePhase.AITurn`; `runAITurn(GameSide.Opponent)`; `advancePhase()` to WeaponAttack; `runAITurn(GameSide.Opponent)`; `advancePhase()` to Heat; `advancePhase()` to End
- **AND** `interactivePhase` SHALL then be `GameOver` if the game is over, else `SelectUnit`

### Requirement: Phase Advancement

`advanceInteractivePhase()` and `skipPhase()` SHALL call `interactiveSession.advancePhase()`, set `session` to `interactiveSession.getSession()`, set `interactivePhase` to `GameOver` if over else `SelectUnit`, and clear `validMovementHexes`, `validTargetIds`, `hitChance` and UI selections.

#### Scenario: Advance interactive phase

- **GIVEN** Initiative phase
- **THEN** `advanceInteractivePhase()` SHALL roll initiative and move to Movement via `advancePhase()`, with the updates above

#### Scenario: Skip phase

- **THEN** `skipPhase()` SHALL call `advancePhase()` with the updates above

### Requirement: Game Actions

`handleAction` SHALL support lock, undo, skip, next-turn and concede, each replacing `session` with the result.

#### Scenario: Lock movement

- **GIVEN** a selected unit in Movement
- **THEN** `handleAction('lock')` SHALL call `lockMovement(session, selectedUnitId)`

#### Scenario: Undo last event

- **THEN** `handleAction('undo')` SHALL drop the last event and rebuild state with `replayToSequence(session, previousSequence)`

#### Scenario: Skip to next phase

- **GIVEN** `canAdvancePhase(session)` is true
- **THEN** `handleAction('skip')` SHALL call `advancePhase(session)`

#### Scenario: Next turn

- **GIVEN** End or Initiative phase
- **THEN** `handleAction('next-turn')` SHALL, from End, `advancePhase` to Initiative, then `rollInitiative(session)`, then `advancePhase` to Movement

#### Scenario: Concede game

- **GIVEN** an active session
- **THEN** `handleAction('concede')` SHALL call `endGame(session, GameSide.Opponent, 'concede')`

### Requirement: Interactive Hex and Token Clicks

The store SHALL route hex and token clicks during interactive play.

#### Scenario: Click hex during movement selection

- **GIVEN** `interactivePhase` SelectMovement and a selected unit
- **THEN** `handleInteractiveHexClick(hex)` SHALL call `moveUnit(selectedUnitId, hex)`

#### Scenario: Click player unit during movement phase

- **THEN** `handleInteractiveTokenClick(unitId)` on a player unit in Movement SHALL call `selectUnitForMovement(unitId)`

#### Scenario: Click player unit during weapon attack phase

- **GIVEN** WeaponAttack and `interactivePhase` SelectUnit
- **THEN** clicking a player unit SHALL set `ui.selectedUnitId`, set `interactivePhase` to `InteractivePhase.SelectTarget` and set `validTargetIds` to all non-destroyed opponent units

#### Scenario: Click opponent unit during target selection

- **GIVEN** WeaponAttack and `interactivePhase` SelectTarget
- **THEN** clicking an opponent unit SHALL call `selectAttackTarget(unitId)`

### Requirement: Game Over Check

The store SHALL check for game over.

#### Scenario: Check game over

- **GIVEN** `isGameOver()` is true
- **THEN** `checkGameOver()` SHALL call `interactiveSession.getResult()`, set `interactivePhase` to `GameOver` and return true

#### Scenario: Game not over

- **GIVEN** `isGameOver()` is false
- **THEN** `checkGameOver()` SHALL return false

### Requirement: Store Reset

The store SHALL reset to its initial state.

#### Scenario: Reset store

- **THEN** `reset()` SHALL restore every field to `initialState`

### Requirement: Session Storage Persistence

The quick game store SHALL persist `game` to session storage and restore it on refresh.

#### Scenario: Persist game state

- **WHEN** any state-modifying action runs on an existing game
- **THEN** `game` SHALL be persisted under `QUICK_GAME_STORAGE_KEY` and `isDirty` SHALL be true

#### Scenario: Restore game state on page refresh

- **GIVEN** a persisted game
- **THEN** initialization SHALL restore `game` and `restoreFromSession()` SHALL return true

#### Scenario: No persisted game

- **THEN** with nothing persisted, `game` SHALL be null and `restoreFromSession()` SHALL return false

### Requirement: Game Lifecycle

The quick game store SHALL start, clear and save quick games.

#### Scenario: Start new game

- **THEN** `startNewGame()` SHALL set `game` to a new `createQuickGameInstance()`, `isDirty` true, `error` null

#### Scenario: Clear game

- **THEN** `clearGame()` SHALL set `game` null, `isDirty` false, `error` null

#### Scenario: Save to session

- **GIVEN** `isDirty=true`
- **THEN** `saveToSession()` SHALL set `isDirty` false; persistence itself is done by middleware

### Requirement: Unit Management

Unit changes SHALL set `isDirty` true; adds and removes SHALL recompute `game.playerForce.totalBV` and `totalTonnage` via `calculateForceTotals(units)`.

#### Scenario: Add unit to player force

- **THEN** `addUnit(request)` SHALL append `createQuickGameUnit(request)` to `game.playerForce.units` and recompute totals

#### Scenario: Remove unit from player force

- **THEN** `removeUnit(instanceId)` SHALL remove that unit and recompute totals

#### Scenario: Update unit skills

- **THEN** `updateUnitSkills(instanceId, gunnery, piloting)` SHALL update that unit's `gunnery` and `piloting`

### Requirement: Scenario Configuration

The quick game store SHALL manage scenario configuration and generation.

#### Scenario: Set scenario config

- **THEN** `setScenarioConfig(config)` SHALL merge the partial `IQuickGameScenarioConfig` into `game.scenarioConfig` and set `isDirty` true

#### Scenario: Generate scenario

- **GIVEN** at least one player unit
- **WHEN** `generateScenario()` is called
- **THEN** with `isLoading` true it SHALL call `scenarioGenerator.generate()` with config mapped from `game.scenarioConfig` and `game.playerForce`, set `game.scenario`, build opponent units from `scenario.opFor.units` via `createQuickGameUnit()`, set `game.opponentForce` with units and totals, then set `isLoading` false and `isDirty` true

#### Scenario: Generate scenario with no units

- **THEN** with no player units `error` SHALL be "Add at least one unit to generate scenario"

### Requirement: Step Navigation

Steps SHALL run SelectUnits → ConfigureScenario → Review. Moves SHALL set `isDirty` true and `error` null.

#### Scenario: Next step

- **GIVEN** SelectUnits with at least one unit
- **THEN** `nextStep()` SHALL set `game.step` to ConfigureScenario

#### Scenario: Next step validation failure

- **GIVEN** SelectUnits with no units
- **THEN** `nextStep()` SHALL set `error` to "Add at least one unit to continue" and stay on SelectUnits

#### Scenario: Previous step

- **GIVEN** ConfigureScenario
- **THEN** `previousStep()` SHALL set `game.step` to SelectUnits

### Requirement: Game Control

The quick game store SHALL start games, auto-resolve battles and launch spectator mode. Details of both engine paths are in Game Engine Integration.

#### Scenario: Start game

- **GIVEN** `canStartGame(game)` is true
- **THEN** `startGame()` SHALL set `game.status` = GameStatus.Active, `game.step` = QuickGameStep.Playing, `game.turn` = 1, `game.phase` = GamePhase.Initiative, `isDirty` = true

#### Scenario: Start battle (auto-resolve)

- **WHEN** `startBattle()` runs with both forces
- **THEN** with `isLoading` true it SHALL adapt every unit via `adaptUnit()`, create a GameEngine, call `engine.runToCompletion(playerAdapted, opponentAdapted, gameUnits)`, and pass the session to `useGameplayStore.getState().setSession(session)`
- **AND** set `game.status` = Completed, `game.step` = QuickGameStep.Results, `game.winner` from `session.currentState.result.winner`, `game.victoryReason` from `session.currentState.result.reason`, `game.endedAt` = now (ISO), `game.events` = `session.events`, then `isLoading` false

#### Scenario: Start spectator mode

- **WHEN** `startSpectatorMode()` runs with both forces
- **THEN** with `isLoading` true it SHALL adapt units via `adaptUnit()`, create a GameEngine, call `engine.createInteractiveSession(playerAdapted, opponentAdapted, gameUnits)` and pass it to `useGameplayStore.getState().setSpectatorMode(interactiveSession, {enabled: true, playing: true, speed: 1})`
- **AND** set `game.status` = GameStatus.Active, `game.step` = QuickGameStep.Playing, then `isLoading` false

### Requirement: Event Recording and Game End

The quick game store SHALL record events and end games.

#### Scenario: Record event

- **THEN** `recordEvent(event)` SHALL append to `game.events` and set `isDirty` true

#### Scenario: End game

- **WHEN** `endGame(winner, reason)` is called on an active game
- **THEN** `game.status` = Completed, `game.step` = QuickGameStep.Results, `game.winner` and `game.victoryReason` as given, `game.endedAt` = now (ISO), `isDirty` = true

### Requirement: Play Again

`playAgain(resetUnits)` SHALL create a new `IQuickGameInstance` and set `isDirty` true.

#### Scenario: Play again with same units

- **GIVEN** a completed game and `resetUnits=false`
- **THEN** player units SHALL be copied with new `instanceId`s and damage reset (heat=0, isDestroyed=false, armor/structure at max), and `game.scenarioConfig` SHALL be copied

#### Scenario: Play again with reset units

- **GIVEN** `resetUnits=true`
- **THEN** the new instance SHALL have the default empty player force

### Requirement: Unit Setup Flow

Units SHALL be added from the compendium, adapted for play and given pilot skills.

#### Scenario: Add unit from compendium to quick game

- **GIVEN** sourceUnitId "atlas-as7-d", chassis="Atlas", variant="AS7-D", bv=1897, tonnage=100
- **WHEN** `addUnit(request)` is called
- **THEN** `createQuickGameUnit(request)` SHALL produce a unit with `instanceId` `unit-${Date.now()}-${random}`, gunnery=4 and piloting=5 unless provided, `maxArmor`/`maxStructure` copied, current armor/structure at max, heat=0, isDestroyed=false, isWithdrawn=false
- **AND** it SHALL be added to `game.playerForce.units` and totals recomputed via `calculateForceTotals(units)`

**Source**: `src/stores/useQuickGameStore.ts:addUnit`, `src/types/quickgame/QuickGameInterfaces.ts:createQuickGameUnit`

#### Scenario: Configure unit pilot skills

- **GIVEN** unit "unit-123" at gunnery=4, piloting=5
- **WHEN** `updateUnitSkills("unit-123", 3, 4)` is called
- **THEN** gunnery SHALL be 3, piloting 4, `isDirty` true, and BV unchanged (BV recalculation is out of scope for quick games)

**Source**: `src/stores/useQuickGameStore.ts:updateUnitSkills`

#### Scenario: Unit adaptation for game engine

- **GIVEN** a unit with sourceUnitId "atlas-as7-d", gunnery=3, piloting=4
- **WHEN** `startBattle()` or `startSpectatorMode()` runs
- **THEN** CompendiumAdapter `adaptUnit(sourceUnitId, {side, gunnery, piloting})` SHALL return an `IAdaptedUnit` with `id` (unique game unit ID), `weapons` (`IWeapon[]` with damage, heat, range), `walkMP`/`runMP`/`jumpMP`, and location-based `armor`/`structure`, which SHALL be passed to GameEngine

**Source**: `src/stores/useQuickGameStore.actions.ts:startBattle,startSpectatorMode`, `src/stores/useQuickGameStore.helpers.ts:adaptUnits`, `src/engine/adapters/CompendiumAdapter.ts:adaptUnit`

### Requirement: Session Storage Persistence Behavior

Quick game state SHALL persist to sessionStorage via zustand persist middleware, survive refreshes and clear when the tab closes. Only `game` is persisted.

#### Scenario: Persist on state change

- **WHEN** any state-modifying action (addUnit, setScenarioConfig, etc.) runs
- **THEN** `game` SHALL be serialized to JSON under sessionStorage key `QUICK_GAME_STORAGE_KEY` ("mekstation-quick-game") automatically, and `isDirty` SHALL be true

**Source**: `src/stores/useQuickGameStore.ts:partialize`, `src/types/quickgame/QuickGameInterfaces.ts:IQuickGameInstance`

#### Scenario: Restore after page refresh

- **GIVEN** a persisted game and a page refresh (F5 or reload)
- **THEN** `game` SHALL be restored exactly, `restoreFromSession()` SHALL return true, and play SHALL resume at the same step (SelectUnits, ConfigureScenario, Review, Playing, Results)

**Source**: `src/stores/useQuickGameStore.ts:restoreFromSession`

#### Scenario: Clear on tab close

- **WHEN** the tab or window closes
- **THEN** the browser SHALL clear sessionStorage, the game SHALL be lost, and a new tab SHALL start with `game=null` (native tab-scoped sessionStorage behavior)

#### Scenario: Partialize excludes transient state

- **THEN** only `game` SHALL be persisted; `isLoading`, `error`, `isDirty` and `seedOverride` SHALL NOT be
- **AND** on restore `isLoading` and `error` SHALL start as false/null

**Source**: `src/stores/useQuickGameStore.ts:partialize`

### Requirement: Game Engine Integration

Quick games SHALL auto-resolve through GameEngine and run spectator mode through InteractiveSession.

#### Scenario: Auto-resolve battle via GameEngine

- **WHEN** `startBattle()` runs with both forces configured
- **THEN** player units SHALL be adapted via `adaptUnit(sourceUnitId, {side: GameSide.Player, gunnery, piloting})` and opponents with `side: GameSide.Opponent`
- **AND** GameEngine SHALL be created with `seed: seedOverride ?? Date.now()` and `engine.runToCompletion(playerAdapted, opponentAdapted, gameUnits)` SHALL run every turn and phase to completion
- **AND** the session SHALL go to `useGameplayStore.getState().setSession(session)`; `game.winner` SHALL be `'player'`, `'opponent'` or `'draw'` from `session.currentState.result.winner`; status, step, victoryReason, `game.events` (full log) and `isLoading` SHALL be set as in Start battle (auto-resolve)

**Source**: `src/stores/useQuickGameStore.actions.ts:startBattle`, `src/engine/GameEngine.ts:runToCompletion`

#### Scenario: Launch spectator mode via InteractiveSession

- **WHEN** `startSpectatorMode()` runs
- **THEN** it SHALL behave as Start spectator mode, and the gameplay store SHALL then drive turn-by-turn AI execution

**Source**: `src/stores/useQuickGameStore.actions.ts:startSpectatorMode`, `src/engine/GameEngine.ts:createInteractiveSession`

#### Scenario: Handoff to gameplay store

- **GIVEN** a completed auto-resolve or active spectator session set in the gameplay store
- **THEN** the gameplay store SHALL own the `IGameSession`, the quick game store SHALL keep `game.events` for replay and stay at Results or Playing
- **AND** the user SHALL be able to view the battle in the gameplay UI and return to start a new game via `playAgain()`

**Source**: `src/stores/useQuickGameStore.actions.ts:startBattle,startSpectatorMode`, `src/stores/useGameplayStore.ts` (referenced)

### Requirement: Scenario Generation Integration

Quick game scenarios SHALL come from the scenario generator service, which also yields the opponent force.

#### Scenario: Generate scenario with faction and difficulty

- **GIVEN** a player force of totalBV=5000 and 2 units, and scenarioConfig difficulty=1.2, enemyFaction=Faction.PIRATES, biome=BiomeType.DESERT
- **WHEN** `generateScenario()` is called
- **THEN** `scenarioGenerator.generate()` SHALL receive:
  - `playerBV: 5000`
  - `playerUnitCount: 2`
  - `faction: Faction.PIRATES`
  - `era: Era.LATE_SUCCESSION_WARS`
  - `difficulty: 1.2`
  - `maxModifiers: scenarioConfig.modifierCount`
  - `allowNegativeModifiers: scenarioConfig.allowNegativeModifiers`
  - `biome: BiomeType.DESERT`
  - `scenarioType: scenarioConfig.scenarioType`
  - `seed: Date.now()`
- **AND** opponent units SHALL be built from the returned `IGeneratedScenario` `opFor.units` via `createQuickGameUnit()`, `game.opponentForce` SHALL get units, totalBV and totalTonnage, `game.scenario` SHALL be set and `isLoading` SHALL be false

**Source**: `src/stores/useQuickGameStore.actions.ts:generateScenario`, `src/services/generators/ScenarioGeneratorService.ts:ScenarioGeneratorService`, `src/services/generators/OpForGeneratorService.ts:OpForGeneratorService` (referenced)

#### Scenario: Scenario generation failure

- **GIVEN** no player units
- **THEN** `error` SHALL be "Add at least one unit to generate scenario", `isLoading` SHALL stay false and no scenario SHALL be generated

**Source**: `src/stores/useQuickGameStore.actions.ts:generateScenario`

### Requirement: Status Color Mapping

`getStatusColor(status)` SHALL map `EncounterStatus` to `StatusBadgeColor`: Draft → 'slate', Ready → 'success', Launched → 'info', Completed → 'slate', unknown → 'slate' (default).

#### Scenario: Get color for Draft status

- **THEN** Draft SHALL return 'slate'

#### Scenario: Get color for Ready status

- **THEN** Ready SHALL return 'success'

#### Scenario: Get color for Launched status

- **THEN** Launched SHALL return 'info'

#### Scenario: Get color for Completed status

- **THEN** Completed SHALL return 'slate'

#### Scenario: Get color for unknown status

- **THEN** an unknown status SHALL return 'slate'

### Requirement: Status Label Mapping

`getStatusLabel(status, verbose?)` SHALL return: Draft → 'Draft'; Ready → 'Ready' ('Ready to Launch' when verbose); Launched → 'In Progress'; Completed → 'Completed'; unknown → the raw status string.

#### Scenario: Get label for Draft status

- **THEN** Draft SHALL return 'Draft'

#### Scenario: Get label for Ready status (non-verbose)

- **THEN** Ready with verbose=false SHALL return 'Ready'

#### Scenario: Get label for Ready status (verbose)

- **THEN** Ready with verbose=true SHALL return 'Ready to Launch'

#### Scenario: Get label for Launched status

- **THEN** Launched SHALL return 'In Progress'

#### Scenario: Get label for Completed status

- **THEN** Completed SHALL return 'Completed'

#### Scenario: Get label for unknown status

- **THEN** an unknown status SHALL return its raw string

### Requirement: Combat State Seeding at Session Creation

Every production session producer SHALL put per-location combat inputs (`armorByLocation`, `structureByLocation`, heat-sink capacity) on the `IGameUnit`s it passes to session creation, so `GameCreated` and initial state carry real BattleMech armor and structure. Producers SHALL derive them from adapted catalog units via `gameUnitsWithAdaptedCombatSeeds` (or equivalent explicit values). `startingInternalStructure` SHALL be seeded with structure so the retreat trigger's structure-loss ratio uses real starting values. Test fixtures that deliberately pass bare `IGameUnit`s keep the legacy empty-map behavior.

**Priority**: Critical

#### Scenario: Campaign encounter launch seeds armor and structure

- **GIVEN** a campaign encounter with a BattleMech force launched via the encounter service
- **THEN** each BattleMech's initial `armor` and `structure` SHALL be non-empty catalog per-location values, and `startingInternalStructure` SHALL equal the seeded structure

#### Scenario: Lobby and pre-battle builders seed armor and structure

- **GIVEN** a session built from hot-seat lobby state or a pre-battle skirmish config
- **THEN** BattleMech units SHALL carry non-empty per-location `armor` and `structure` identical to their adapted catalog values

#### Scenario: Guest mirror inherits seeded state

- **GIVEN** a host session from a seeded producer
- **WHEN** a guest creates its P2P mirror
- **THEN** the mirror's units SHALL carry the same seeded armor and structure (the mirror stays a value-equal twin; the guarantee comes from the host producer)

#### Scenario: Synthetic fixtures keep the legacy path

- **GIVEN** a fixture with bare `IGameUnit`s and no construction inputs
- **THEN** `armor` and `structure` SHALL remain empty maps

### Requirement: Store Phase Actions Use the Guarded Advance

With an interactive session, the gameplay store's Skip, Next Turn and interactive Advance actions SHALL advance through `InteractiveSession.advancePhase()` and SHALL NOT append a bare `PhaseChanged` to the store's session copy. Leaving a phase SHALL resolve it: declared weapon and physical attacks resolve, damage PSRs queue and the End-phase queue drains, the morale and withdrawal pass runs, and the End-phase advance honours the game-over guard. Afterwards the store session SHALL be the interactive session's session. PhysicalAttack SHALL be advanceable via interactive Advance. A store session without an interactive session MAY use the raw advance.

#### Scenario: Skip resolves declared attacks before the phase flips

- **GIVEN** WeaponAttack with every unit locked and declared attacks unresolved
- **WHEN** Skip runs
- **THEN** every declared attack SHALL resolve, the phase SHALL become PhysicalAttack, and the store session SHALL be the interactive session's session

#### Scenario: Skip in End drains PSRs and respects the game-over guard

- **GIVEN** End with a queued PSR
- **WHEN** Skip runs
- **THEN** the PSR SHALL resolve and the phase SHALL become Initiative
- **WHEN** the game is already over in End
- **THEN** the phase SHALL NOT advance to Initiative, and the game SHALL be finalized with the store showing game over

#### Scenario: Next Turn drains the End phase, then rolls initiative

- **GIVEN** End with a queued PSR
- **WHEN** Next Turn runs
- **THEN** the PSR SHALL resolve and the phase SHALL become Movement

#### Scenario: Advance in PhysicalAttack resolves physical attacks

- **GIVEN** PhysicalAttack with a declared physical attack
- **WHEN** interactive Advance runs
- **THEN** the attack SHALL resolve and the phase SHALL become Heat

### Requirement: Self-contained development opening

Every new producer 3 battle SHALL store a validated configuration in GameCreated with the seed, scenario flags, pinned base, rules revision and all resolved values. Projection, play, rewind and recovery SHALL use the opening copy. Post-launch changes to the rules SHALL be refused. New standalone games SHALL use the supported default. A linked game SHALL require an authorized selection.

#### Scenario: The campaign resets during a battle

- **WHEN** a battle started with zero wound penalty is reopened after the campaign changes
- **THEN** its original penalty, cover, flags and other launch facts govern the next command

#### Scenario: A damaged unit returns to battle

- **WHEN** the opening supplies campaign condition
- **THEN** the engine restores remaining armor, internal structure, heat, pilot wounds and ammunition by bin while retaining construction limits
- **AND** vehicle and aerospace damage calculations start with the same remaining points as the unit state
- **AND** missing locations, unknown bins, excess quantities and conflicting construction limits prevent play

### Requirement: Filtered solo battle display

The event-log owner SHALL derive the local player's display from the visible events and the verified opening. It SHALL preserve the visible events' original identities and sequence numbers. The response SHALL omit the seed, private roll records and unrevealed opposing choices. Display mode SHALL be separate from continuation.

#### Scenario: A sealed choice leaves a sequence gap

- **WHEN** the source withholds an opposing declaration and displays a later visible event
- **THEN** the visible log starts at sequence zero and may have gaps
- **AND** it rejects a second opening, a foreign match ID or a sequence that is unsafe, repeated or out of order

#### Scenario: A display is offered for continuation

- **WHEN** a caller requests both modes, requests a filtered display of a historical opening or tries to resume from the seedless response
- **THEN** the owner refuses the request
- **AND** ordinary historical review remains available and continuation still requires the complete verified log

### Requirement: Local random continuation

A new browser battle SHALL record dice and AI draw positions at complete batch boundaries. Recovery SHALL verify the recorded rolls against the seeded stream and resume both streams without ambient dice. A refused command SHALL return the dice it consumed.

#### Scenario: An earlier event is missing its stamp

- **WHEN** a stale caller appends events including a later stamp that matches the live log
- **THEN** the recorder restores known earlier stamps and keeps the live phase events consistent with the log
- **AND** an unverified prefix cannot skip the check solely because its last event matches

#### Scenario: A copy is missing a batch

- **WHEN** a current local log lacks complete evidence or includes server stamps
- **THEN** browser recovery refuses it
- **AND** old recordings keep their historical reading behavior

## Dependencies

- **game-event-system**: typed event factories
- **game-state-management**: `deriveState`; `allUnitsLocked` for phase guards
- **to-hit-resolution**: `calculateToHit`, `determineHitLocationFromRoll`, `isHeadHit` (head-hit pilot-damage classification)
- **spatial-combat-system**: `calculateFiringArc`
- **damage-system**: `resolveDamage` (armor/structure/pilot damage)
- **critical-hit-resolution**: `resolveCriticalHits`, `checkTACTrigger`, `processTAC`, `buildDefaultCriticalSlotManifest`
- **piloting-skill-rolls**: `resolveAllPSRs`, `checkPhaseDamagePSR`, `isLegLocation`, `isGyroDestroyed`
- **fall-mechanics**: `resolveFall`
- **weapon-resolution-system**: cluster/special weapon mechanics via weapon attack data
- **combat-resolution**: attack rules (`IWeaponData`, firing arcs, injectable dice)

Used by: Campaign System (progression, pilot XP, repair), Battle Replay, Combat Analytics, Multiplayer Sync, AI System, and the stores below.

## Stores and Utilities

- **Encounter Store** (`src/stores/useEncounterStore.ts`): Zustand store for encounter state; persists through API routes so SQLite is not bundled in the browser.
- **Gameplay Store** (`src/stores/useGameplayStore.ts`): Zustand store for session and interactive UI state.
- **Quick Game Store** (`src/stores/useQuickGameStore.ts`): Zustand store for standalone, campaign-free quick games. Units come from the compendium, are adapted, then auto-resolved or played interactively; sessionStorage survives refresh and clears on tab close. **Source**: `src/stores/useQuickGameStore.ts:useQuickGameStore`, `src/types/quickgame/QuickGameInterfaces.ts`, `src/engine/GameEngine.ts:GameEngine`
- **Quick Session Workflow**: unit selection → compendium adapter → game engine → gameplay store. **Source**: `src/stores/useQuickGameStore.actions.ts:startBattle,startSpectatorMode`, `src/engine/GameEngine.ts:runToCompletion,createInteractiveSession`, `src/engine/adapters/CompendiumAdapter.ts:adaptUnit`
- **Encounter Status Utilities** (`src/utils/encounterStatus.ts`): shared status display helpers.

## Data Model Requirements

### IEncounter

```typescript
interface IEncounter {
  id: string;
  name: string;
  description: string | null;
  status: EncounterStatus;
  playerForceId: string | null;
  opponentForceId: string | null;
  playerForce: {
    forceId: string;
    forceName: string;
    totalBV: number;
    unitCount: number;
  } | null;
  opponentForce: {
    forceId: string;
    forceName: string;
    totalBV: number;
    unitCount: number;
  } | null;
  scenarioTemplate: ScenarioTemplateType | null;
  mapId: string | null;
  turnLimit: number | null;
  createdAt: string;
  updatedAt: string;
}
```

### IEncounterValidationResult

```typescript
interface IEncounterValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}
```

### EncounterStatus

```typescript
enum EncounterStatus {
  Draft = 'draft',
  Ready = 'ready',
  Launched = 'launched',
  Completed = 'completed',
}
```

### ScenarioTemplateType

```typescript
type ScenarioTemplateType = 'skirmish' | 'ambush' | 'holdout' | 'custom';
```

### IGameSession

```typescript
interface IGameSession {
  id: string;
  config: IGameConfig;
  units: IGameUnit[];
  events: IGameEvent[];
  currentState: IGameState;
  createdAt: string;
  updatedAt: string;
}
```

### IGameplayUIState

```typescript
interface IGameplayUIState {
  selectedUnitId: string | null;
  targetUnitId: string | null;
  queuedWeaponIds: string[];
}

const DEFAULT_UI_STATE: IGameplayUIState = {
  selectedUnitId: null,
  targetUnitId: null,
  queuedWeaponIds: [],
};
```

### IWeaponStatus

```typescript
interface IWeaponStatus {
  id: string;
  name: string;
  damage: number;
  heat: number;
  minRange: number;
  shortRange: number;
  mediumRange: number;
  longRange: number;
  isEnabled: boolean;
  ammoRemaining?: number;
}
```

### GamePhase

```typescript
enum GamePhase {
  Initiative = 'initiative',
  Movement = 'movement',
  WeaponAttack = 'weapon_attack',
  PhysicalAttack = 'physical_attack',
  Heat = 'heat',
  End = 'end',
}
```

### GameSide

```typescript
enum GameSide {
  Player = 'player',
  Opponent = 'opponent',
}
```

### Facing

```typescript
enum Facing {
  North = 0,
  NorthEast = 1,
  SouthEast = 2,
  South = 3,
  SouthWest = 4,
  NorthWest = 5,
}
```

### MovementType

Use `MovementType` in `src/types/gameplay/HexGridInterfaces.ts` for stationary, walk, run, sprint, evade and jump.

### IQuickGameState

```typescript
interface IQuickGameState {
  game: IQuickGameInstance | null;
  isLoading: boolean;
  error: string | null;
  isDirty: boolean;
}
```

### IQuickGameActions

```typescript
interface IQuickGameActions {
  startNewGame: () => void;
  clearGame: () => void;
  clearError: () => void;
  addUnit: (request: IQuickGameUnitRequest) => void;
  removeUnit: (instanceId: string) => void;
  updateUnitSkills: (
    instanceId: string,
    gunnery: number,
    piloting: number,
  ) => void;
  setScenarioConfig: (config: Partial<IQuickGameScenarioConfig>) => void;
  generateScenario: () => void;
  nextStep: () => void;
  previousStep: () => void;
  startGame: () => void;
  startBattle: () => Promise<void>;
  startSpectatorMode: () => Promise<void>;
  recordEvent: (event: IGameEvent) => void;
  endGame: (winner: 'player' | 'opponent' | 'draw', reason: string) => void;
  playAgain: (resetUnits: boolean) => void;
  restoreFromSession: () => boolean;
  saveToSession: () => void;
}
```

### IQuickGameUnitRequest

```typescript
interface IQuickGameUnitRequest {
  readonly sourceUnitId: string;
  readonly name: string;
  readonly chassis: string;
  readonly variant: string;
  readonly bv: number;
  readonly tonnage: number;
  readonly gunnery?: number; // Default 4
  readonly piloting?: number; // Default 5
  readonly pilotName?: string;
  readonly maxArmor: Record<string, number>;
  readonly maxStructure: Record<string, number>;
}
```

**Source**: `src/types/quickgame/QuickGameInterfaces.ts:IQuickGameUnitRequest`

### IQuickGameUnit

```typescript
interface IQuickGameUnit {
  readonly instanceId: string; // Generated: unit-${Date.now()}-${random}
  readonly sourceUnitId: string;
  readonly name: string;
  readonly chassis: string;
  readonly variant: string;
  readonly bv: number;
  readonly tonnage: number;
  readonly gunnery: number;
  readonly piloting: number;
  readonly pilotName?: string;
  readonly maxArmor: Record<string, number>;
  readonly maxStructure: Record<string, number>;
  armor: Record<string, number>; // Mutable (damage tracking)
  structure: Record<string, number>; // Mutable (damage tracking)
  heat: number; // Mutable
  isDestroyed: boolean; // Mutable
  isWithdrawn: boolean; // Mutable
}
```

**Source**: `src/types/quickgame/QuickGameInterfaces.ts:IQuickGameUnit`

### IAdaptedUnit

```typescript
interface IAdaptedUnit {
  id: string;
  weapons: readonly IWeapon[];
  walkMP: number;
  runMP: number;
  jumpMP: number;
  armor: Record<string, number>;
  structure: Record<string, number>;
  // ... additional game engine fields
}
```

**Source**: `src/engine/types.ts:IAdaptedUnit` (referenced)

### GameStatus

```typescript
enum GameStatus {
  Setup = 'setup',
  Active = 'active',
  Completed = 'completed',
}
```

**Source**: `src/types/gameplay/GameSessionCoreTypes.ts:GameStatus` (referenced)

### Faction

```typescript
enum Faction {
  PIRATES = 'pirates',
  HOUSE_STEINER = 'house_steiner',
  HOUSE_DAVION = 'house_davion',
  HOUSE_LIAO = 'house_liao',
  HOUSE_MARIK = 'house_marik',
  HOUSE_KURITA = 'house_kurita',
  // ... additional factions
}
```

**Source**: `src/constants/scenario/rats/ratTypes.ts:Faction` (referenced)

### QUICK_GAME_STORAGE_KEY

```typescript
export const QUICK_GAME_STORAGE_KEY = 'mekstation-quick-game';
```

**Source**: `src/types/quickgame/QuickGameInterfaces.ts:QUICK_GAME_STORAGE_KEY`
