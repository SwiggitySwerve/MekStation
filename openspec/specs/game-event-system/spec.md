# Game Event System Specification

## Purpose

Event-sourcing foundation for gameplay. Factory functions create immutable, timestamped, typed events for every battle action and state change (creation, initiative, movement, attacks, damage, heat, pilot injury, destruction). Events are the single source of truth for battle state; game-state-management derives current state from them and replay reconstructs battles from them.

## Requirements

### Requirement: Event ID Generation

`generateEventId` SHALL return a UUID v4 string, unique across calls.

#### Scenario: Generate unique event ID

- **WHEN** `generateEventId` is called repeatedly
- **THEN** each result SHALL be a valid UUID v4 and all SHALL be unique

#### Scenario: Event IDs are globally unique

- **GIVEN** 1000 calls to `generateEventId`
- **THEN** no duplicate IDs SHALL exist

### Requirement: Base Event Properties

A base event SHALL have `id` (UUID), `gameId`, `sequence`, `timestamp` (ISO 8601), `type`, `turn`, `phase`, optional `actorId` and optional `replaySource: ReplaySource`.

#### Scenario: Create base event with all properties

- **GIVEN** gameId="game-123", sequence=5, type=GameEventType.MovementDeclared, turn=3, phase=GamePhase.Movement, actorId="mech-1", replaySource=ReplaySource.Swarm
- **THEN** the event SHALL carry those values plus a UUID `id` and ISO 8601 `timestamp`

#### Scenario: Create base event without actorId

- **GIVEN** gameId="game-456", sequence=1, type=GameEventType.GameCreated, turn=0, phase=GamePhase.Initiative, replaySource=ReplaySource.Quick and no actorId
- **THEN** `actorId` SHALL be undefined and `replaySource` SHALL be ReplaySource.Quick

#### Scenario: Timestamp is ISO 8601 format

- **THEN** every event timestamp SHALL be a valid ISO 8601 string (e.g. "2026-02-12T10:30:00.000Z")

#### Scenario: replaySource is optional for legacy streams

- **GIVEN** an event built without `replaySource` (legacy path)
- **THEN** the event SHALL be valid, `replaySource` SHALL be `undefined` and `JSON.stringify` SHALL omit it

### Requirement: Lifecycle Event Factories

Factories SHALL exist for GameCreated, GameStarted and GameEnded. GameCreated always has sequence=0, turn=0, phase=Initiative. GameStarted has turn=1, phase=Initiative. `winner` on GameEnded is a `GameSide` or `"draw"`.

#### Scenario: Create GameCreated event

- **GIVEN** gameId="game-1", config={mapSize: 20, turnLimit: 10}, units=[{id: "mech-1", ...}, {id: "mech-2", ...}]
- **WHEN** `createGameCreatedEvent(gameId, config, units)` is called
- **THEN** type=GameCreated, sequence=0, turn=0, phase=Initiative and payload SHALL contain config and units

#### Scenario: Create GameStarted event

- **WHEN** `createGameStartedEvent("game-1", 1, GameSide.Player)` is called
- **THEN** type=GameStarted, turn=1, phase=Initiative and payload.firstSide=Player

#### Scenario: Create GameEnded event with winner

- **WHEN** `createGameEndedEvent("game-1", 50, 5, GamePhase.WeaponAttack, GameSide.Player, "destruction")` is called
- **THEN** type=GameEnded, turn=5, phase=WeaponAttack and payload winner=Player, reason="destruction"

#### Scenario: Create GameEnded event with draw

- **WHEN** `createGameEndedEvent("game-1", 100, 10, GamePhase.End, "draw", "turn_limit")` is called
- **THEN** payload SHALL contain winner="draw", reason="turn_limit"

### Requirement: Turn/Phase Event Factories

`createPhaseChangedEvent(gameId, sequence, turn, fromPhase, toPhase)` SHALL produce type=PhaseChanged whose envelope `phase` is the new phase (`toPhase`).

#### Scenario: Create PhaseChanged event

- **WHEN** called with ("game-1", 10, 2, Movement, WeaponAttack)
- **THEN** type=PhaseChanged, turn=2, phase=WeaponAttack and payload fromPhase=Movement, toPhase=WeaponAttack

#### Scenario: Phase transition from Initiative to Movement

- **GIVEN** fromPhase=Initiative, toPhase=Movement
- **THEN** the event phase SHALL be Movement

### Requirement: Initiative Event Factories

`createInitiativeRolledEvent(gameId, sequence, turn, playerRoll, opponentRoll, winner, movesFirst)` SHALL produce type=InitiativeRolled, phase=Initiative, carrying `winner` and `movesFirst` as separate fields.

#### Scenario: Create InitiativeRolled event with player winner

- **WHEN** called with ("game-1", 2, 1, 8, 5, Player, Player)
- **THEN** type=InitiativeRolled, turn=1, phase=Initiative and payload playerRoll=8, opponentRoll=5, winner=Player, movesFirst=Player

#### Scenario: Create InitiativeRolled event with tie (winner loses next roll)

- **GIVEN** playerRoll=7, opponentRoll=7, winner=GameSide.Opponent, movesFirst=GameSide.Player
- **THEN** payload SHALL contain winner=Opponent (lost tie-breaker) and movesFirst=Player (won this roll)

### Requirement: Movement Event Factories

MovementDeclared and MovementLocked SHALL use phase=Movement and actorId=unitId. Use [heat-management-system](../heat-management-system/spec.md) for jump heat, including the standard minimum of 3.

#### Scenario: Create MovementDeclared event

- **WHEN** `createMovementDeclaredEvent("game-1", 5, 1, "mech-1", {q:0,r:0}, {q:3,r:2}, Facing.North, MovementType.Walk, 5, 0)` is called
- **THEN** type=MovementDeclared, turn=1, phase=Movement, actorId="mech-1"
- **AND** payload SHALL contain unitId="mech-1", from={q:0,r:0}, to={q:3,r:2}, facing=North, movementType=Walk, mpUsed=5, heatGenerated=0

#### Scenario: Create MovementDeclared event with jump heat

- **GIVEN** movementType=Jump, mpUsed=4
- **THEN** payload heatGenerated SHALL be 4

#### Scenario: Create MovementLocked event

- **WHEN** `createMovementLockedEvent("game-1", 6, 1, "mech-1")` is called
- **THEN** type=MovementLocked, turn=1, phase=Movement, actorId="mech-1" and payload.unitId="mech-1"

### Requirement: Combat Event Factories

AttackDeclared, AttackLocked, AttackResolved and DamageApplied SHALL use phase=WeaponAttack. Attack events use actorId=attacker; DamageApplied uses actorId=damaged unit. A miss carries undefined `location` and `damage`.

#### Scenario: Create AttackDeclared event

- **WHEN** `createAttackDeclaredEvent("game-1", 10, 1, "mech-1", "mech-2", ["medium-laser-1", "medium-laser-2"], 8, [{source: "range", value: 2}])` is called
- **THEN** type=AttackDeclared, turn=1, phase=WeaponAttack, actorId="mech-1"
- **AND** payload SHALL contain attackerId, targetId, weapons, toHitNumber=8 and modifiers exactly as given

#### Scenario: Create AttackDeclared event with weapon attack data

- **GIVEN** weaponAttacks=[{weaponId: "ppc-1", toHitNumber: 7, damage: 10}]
- **THEN** payload SHALL contain that weaponAttacks array

#### Scenario: Create AttackLocked event

- **WHEN** `createAttackLockedEvent("game-1", 11, 1, "mech-1")` is called
- **THEN** type=AttackLocked, turn=1, phase=WeaponAttack, actorId="mech-1" and payload.unitId="mech-1"

#### Scenario: Create AttackResolved event with hit

- **WHEN** `createAttackResolvedEvent("game-1", 12, 1, "mech-1", "mech-2", "medium-laser-1", 9, 8, true, "CT", 5)` is called
- **THEN** type=AttackResolved, turn=1, phase=WeaponAttack, actorId="mech-1"
- **AND** payload SHALL contain attackerId="mech-1", targetId="mech-2", weaponId="medium-laser-1", roll=9, toHitNumber=8, hit=true, location="CT", damage=5

#### Scenario: Create AttackResolved event with miss

- **GIVEN** roll=5, toHitNumber=8, hit=false
- **THEN** payload SHALL contain hit=false, location=undefined, damage=undefined

#### Scenario: Create DamageApplied event

- **WHEN** `createDamageAppliedEvent("game-1", 13, 1, "mech-2", "CT", 5, 10, 15, false)` is called
- **THEN** type=DamageApplied, turn=1, phase=WeaponAttack, actorId="mech-2"
- **AND** payload SHALL contain unitId="mech-2", location="CT", damage=5, armorRemaining=10, structureRemaining=15, locationDestroyed=false

#### Scenario: Create DamageApplied event with criticals

- **GIVEN** criticals=["medium-laser-1", "heat-sink-2"]
- **THEN** payload SHALL contain those criticals

#### Scenario: Create DamageApplied event with location destroyed

- **GIVEN** armorRemaining=0, structureRemaining=0, locationDestroyed=true
- **THEN** payload SHALL contain locationDestroyed=true

### Requirement: Heat Event Factories

`createHeatGeneratedEvent(gameId, sequence, turn, phase, unitId, amount, source, newTotal)` SHALL use the given phase. `createHeatDissipatedEvent(gameId, sequence, turn, unitId, amount, newTotal)` SHALL use phase=Heat, store `amount` as a negative number and set source="dissipation".

#### Scenario: Create HeatGenerated event from movement

- **WHEN** called with ("game-1", 7, 1, Movement, "mech-1", 4, "movement", 4)
- **THEN** type=HeatGenerated, turn=1, phase=Movement, actorId="mech-1" and payload unitId="mech-1", amount=4, source="movement", newTotal=4

#### Scenario: Create HeatGenerated event from weapons

- **GIVEN** amount=10, source="weapons", newTotal=14
- **THEN** payload SHALL carry those values

#### Scenario: Create HeatDissipated event

- **WHEN** `createHeatDissipatedEvent("game-1", 20, 1, "mech-1", 10, 4)` is called
- **THEN** type=HeatDissipated, turn=1, phase=Heat, actorId="mech-1"
- **AND** payload SHALL contain unitId="mech-1", amount=-10, source="dissipation", newTotal=4

### Requirement: Pilot Status Event Factories

PilotHit and UnitDestroyed SHALL use the given phase and actorId=unitId. `consciousnessCheckPassed` is undefined when no check is required.

#### Scenario: Create PilotHit event from head hit

- **WHEN** `createPilotHitEvent("game-1", 15, 1, WeaponAttack, "mech-2", 1, 1, "head_hit", true, true)` is called
- **THEN** type=PilotHit, turn=1, phase=WeaponAttack, actorId="mech-2"
- **AND** payload SHALL contain unitId="mech-2", wounds=1, totalWounds=1, source="head_hit", consciousnessCheckRequired=true, consciousnessCheckPassed=true

#### Scenario: Create PilotHit event from ammo explosion

- **GIVEN** source="ammo_explosion", wounds=2, totalWounds=3
- **THEN** payload SHALL carry those values

#### Scenario: Create PilotHit event without consciousness check

- **GIVEN** consciousnessCheckRequired=false
- **THEN** payload SHALL contain consciousnessCheckRequired=false, consciousnessCheckPassed=undefined

#### Scenario: Create UnitDestroyed event from damage

- **WHEN** `createUnitDestroyedEvent("game-1", 16, 1, WeaponAttack, "mech-2", "damage")` is called
- **THEN** type=UnitDestroyed, turn=1, phase=WeaponAttack, actorId="mech-2" and payload unitId="mech-2", cause="damage"

#### Scenario: Create UnitDestroyed event from pilot death

- **GIVEN** cause="pilot_death"
- **THEN** payload SHALL contain cause="pilot_death"

### Requirement: Critical Hit Event Factories

`createCriticalHitResolvedEvent(gameId, sequence, turn, phase, unitId, location, slotIndex, componentType, componentName, effect, destroyed)` SHALL produce type=CriticalHitResolved with actorId=unitId.

#### Scenario: Create CriticalHitResolved event with component destroyed

- **WHEN** called with ("game-1", 14, 1, WeaponAttack, "mech-2", "RT", 3, "weapon", "medium-laser-1", "destroyed", true)
- **THEN** type=CriticalHitResolved, turn=1, phase=WeaponAttack, actorId="mech-2" and the payload SHALL carry every argument after `phase`

#### Scenario: Create CriticalHitResolved event with component damaged

- **GIVEN** effect="damaged", destroyed=false
- **THEN** payload SHALL carry those values

### Requirement: Piloting Skill Roll Event Factories

PSRTriggered, PSRResolved and UnitFell SHALL use the given phase and actorId=unitId.

#### Scenario: Create PSRTriggered event

- **WHEN** `createPSRTriggeredEvent("game-1", 17, 1, WeaponAttack, "mech-2", "20+ damage", 1, "damage")` is called
- **THEN** type=PSRTriggered, turn=1, phase=WeaponAttack, actorId="mech-2"
- **AND** payload SHALL contain unitId="mech-2", reason="20+ damage", additionalModifier=1, triggerSource="damage"

#### Scenario: Create PSRResolved event with pass

- **WHEN** `createPSRResolvedEvent("game-1", 18, 1, WeaponAttack, "mech-2", 7, 9, 2, true, "20+ damage")` is called
- **THEN** type=PSRResolved, turn=1, phase=WeaponAttack, actorId="mech-2"
- **AND** payload SHALL contain unitId="mech-2", targetNumber=7, roll=9, modifiers=2, passed=true, reason="20+ damage"

#### Scenario: Create PSRResolved event with fail

- **GIVEN** roll=5, passed=false
- **THEN** payload SHALL carry those values

#### Scenario: Create UnitFell event

- **WHEN** `createUnitFellEvent("game-1", 19, 1, WeaponAttack, "mech-2", 10, Facing.South, 1)` is called
- **THEN** type=UnitFell, turn=1, phase=WeaponAttack, actorId="mech-2" and payload unitId="mech-2", fallDamage=10, newFacing=South, pilotDamage=1

### Requirement: Shutdown/Startup Event Factories

ShutdownCheck and StartupAttempt SHALL use the given phase and actorId=unitId.

#### Scenario: Create ShutdownCheck event with shutdown

- **WHEN** `createShutdownCheckEvent("game-1", 21, 1, Heat, "mech-1", 30, 13, 10, true)` is called
- **THEN** type=ShutdownCheck, turn=1, phase=Heat, actorId="mech-1"
- **AND** payload SHALL contain unitId="mech-1", heatLevel=30, targetNumber=13, roll=10, shutdownOccurred=true

#### Scenario: Create ShutdownCheck event without shutdown

- **GIVEN** roll=14, shutdownOccurred=false
- **THEN** payload SHALL carry those values

#### Scenario: Create StartupAttempt event with success

- **WHEN** `createStartupAttemptEvent("game-1", 22, 2, Heat, "mech-1", 8, 10, true)` is called
- **THEN** type=StartupAttempt, turn=2, phase=Heat, actorId="mech-1" and payload unitId="mech-1", targetNumber=8, roll=10, success=true

#### Scenario: Create StartupAttempt event with failure

- **GIVEN** roll=5, success=false
- **THEN** payload SHALL carry those values

### Requirement: Ammo Consumption Event Factories

`createAmmoConsumedEvent(gameId, sequence, turn, phase, unitId, binId, weaponType, roundsConsumed, roundsRemaining)` SHALL produce type=AmmoConsumed with actorId=unitId. `roundsRemaining=0` means the bin is empty.

#### Scenario: Create AmmoConsumed event

- **WHEN** called with ("game-1", 23, 1, WeaponAttack, "mech-1", "lrm-ammo-1", "LRM 10", 10, 230)
- **THEN** type=AmmoConsumed, turn=1, phase=WeaponAttack, actorId="mech-1" and the payload SHALL carry every argument after `phase`

#### Scenario: Create AmmoConsumed event with ammo depleted

- **GIVEN** roundsConsumed=10, roundsRemaining=0
- **THEN** payload SHALL contain roundsRemaining=0

### Requirement: Event Serialization

`serializeEvent`/`deserializeEvent` and `serializeEvents`/`deserializeEvents` SHALL convert events and arrays to and from JSON without loss.

#### Scenario: Serialize single event

- **GIVEN** an event with id="evt-1", type=MovementDeclared, payload={unitId: "mech-1", ...}
- **THEN** `serializeEvent(event)` SHALL return valid JSON containing every property

#### Scenario: Deserialize single event

- **THEN** `deserializeEvent(json)` of a valid event SHALL return an `IGameEvent` whose properties match the original

#### Scenario: Serialize event array

- **THEN** `serializeEvents` of 3 events SHALL return valid JSON containing all 3

#### Scenario: Deserialize event array

- **THEN** `deserializeEvents(json)` SHALL return an `IGameEvent[]` of the original length

#### Scenario: Round-trip serialization preserves data

- **THEN** serializing then deserializing a fully populated event SHALL yield a deeply equal event

### Requirement: Event Envelope Side Denormalization

`IGameEventBase` SHALL carry optional `side: GameSide`, derived from `actorId` at emission so consumers (metrics, scenario tests, readable formatter, replay viewers) need not join `unitId` to `IGameUnit.side`. `createGameEvent` in `src/simulation/runner/phases/utils.ts` SHALL use the `MetricsCollector.sideFromUnitId` prefix rules:

- `'player-'` prefix → `GameSide.Player`
- `'opponent-'` prefix → `GameSide.Opponent`
- undefined or unmatched `actorId` (system events such as turn lifecycle) → `side` omitted

The field is optional so legacy NDJSON streams replay unchanged.

#### Scenario: Player-prefixed actor produces side=player

- **GIVEN** a `damage_applied` event with `actorId: 'player-1'`
- **THEN** `createGameEvent` SHALL set `side: GameSide.Player`

#### Scenario: Opponent-prefixed actor produces side=opponent

- **GIVEN** an `attack_resolved` event with `actorId: 'opponent-2'`
- **THEN** `createGameEvent` SHALL set `side: GameSide.Opponent`

#### Scenario: System-authored events (no actorId) omit the side field

- **GIVEN** a `turn_started` event without `actorId`
- **THEN** the event SHALL have no `side` (or `undefined`) and `JSON.stringify` SHALL omit it

#### Scenario: Legacy event streams replay despite missing side

- **GIVEN** a legacy NDJSON log with no `side` fields
- **WHEN** `MetricsCollector` or another consumer processes it
- **THEN** processing SHALL succeed and consumers MAY fall back to `sideFromUnitId(actorId)`

### Requirement: Turn Lifecycle Event Emission Contract

The simulation runner SHALL emit `turn_started`, `turn_ended` and `phase_changed` at every turn and phase boundary in increasing `sequence` order. They have no `actorId` and therefore no `side`.

#### Scenario: Every turn boundary emits turn_started and turn_ended

- **GIVEN** a simulation of N turns
- **THEN** the log SHALL contain exactly N `turn_started` and N `turn_ended` events
- **AND** for each turn t, `turn_started` SHALL precede `turn_ended` by `sequence`

#### Scenario: Every phase change inside a turn emits phase_changed

- **GIVEN** a turn traversing Movement → WeaponAttack → PhysicalAttack → PostCombat
- **THEN** the turn SHALL contain at least three `phase_changed` events, one per boundary
- **AND** each `phase_changed.payload.phase` SHALL be the upcoming phase

### Requirement: Initiative Event Emission Contract

With dice-based initiative, the runner SHALL emit `initiative_rolled` at the start of every turn, carrying each side's roll and the winner.

#### Scenario: Initiative rolled at turn start

- **GIVEN** a new turn with dice-based initiative
- **THEN** `initiative_rolled` SHALL precede the turn's first phase event and carry both sides' rolls

### Requirement: Event Envelope Replay Source Discriminator

`IGameEventBase` SHALL carry optional `replaySource: ReplaySource`, set at emission by the emitting subsystem: swarm runner `Swarm`, quick game `Quick`, future PvP `PvP`, future campaign emitter `Campaign`. `createGameEvent` (`src/simulation/runner/phases/utils.ts`) SHALL accept `replaySource` and write it through. The field is optional so legacy NDJSON replays unchanged. It SHALL be named `replaySource`, never `source`, to avoid colliding with payload `source` on heat (`'movement'|'weapons'|'dissipation'`) and pilot-hit (`'head_hit'|'ammo_explosion'|...`) events.

#### Scenario: Swarm runner emits events with replaySource=swarm

- **WHEN** the CLI swarm runner emits any event via `createGameEvent`
- **THEN** it SHALL have `replaySource: ReplaySource.Swarm`

#### Scenario: Quick game emits events with replaySource=quick

- **WHEN** an in-app quick game appends any event to the in-process store
- **THEN** it SHALL have `replaySource: ReplaySource.Quick`

#### Scenario: Legacy event streams replay despite missing replaySource

- **GIVEN** a legacy NDJSON log with no `replaySource`
- **WHEN** the replay viewer or backfill scan loads it
- **THEN** processing SHALL succeed
- **AND** consumers MAY infer `ReplaySource.Swarm` for files under the legacy flat `simulation-reports/games/<ts>/` layout

#### Scenario: replaySource serializes through NDJSON round-trip

- **GIVEN** an event with `replaySource: ReplaySource.Quick`
- **WHEN** it is `JSON.stringify`-ed and `JSON.parse`-d
- **THEN** the parsed `replaySource` SHALL equal `'quick'` and compare equal to `ReplaySource.Quick`

### Requirement: Existing Combat Events Retain Domain Semantics in the Journal

The journal envelope SHALL carry the existing typed `IGameEvent` payload without replacing combat reducers or changing legal outcomes. Every committed event SHALL keep its match, actor, visibility, side, replay provenance, schema version and durable affected-entity links.

#### Scenario: Existing movement event is journaled

- **WHEN** the engine accepts a legal movement command
- **THEN** the committed payload SHALL keep existing movement semantics
- **AND** replay through the existing reducer SHALL produce the same post-movement state as live application

## Dependencies

- **game-state-management**: derives battle state from events
- **combat-analytics**: damage matrix, kill credits, unit performance
- **battle-replay**: reconstructs battles from serialized events
- **campaign-system**: archives battle history
- **multiplayer-sync**: transmits events between clients
