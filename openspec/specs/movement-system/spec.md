# movement-system Specification

## Purpose

Defines Movement System requirements for Walk/Run MP Calculation, Jump Jets, Movement Enhancements, and Variable Equipment Context, preserving the source-of-truth scope introduced by archived change implement-phase2-construction.
## Requirements
### Requirement: Walk/Run MP Calculation

Movement points SHALL be calculated from engine rating and tonnage.

#### Scenario: Walk MP

- **WHEN** calculating walk MP
- **THEN** walkMP = floor(engineRating / tonnage)
- **AND** minimum walk MP = 1

#### Scenario: Run MP

- **WHEN** calculating run MP
- **THEN** runMP = ceil(walkMP × 1.5)

### Requirement: Jump Jets

The system SHALL support 8 jump jet types.

#### Scenario: Standard jump jets

- **WHEN** using standard jump jets
- **THEN** jump MP = number of jump jets
- **AND** jump jets SHALL not exceed walk MP
- **AND** weight varies by tonnage class

### Requirement: Movement Enhancements

The system SHALL support MASC, TSM, Supercharger, and Partial Wing with accurate variable calculations using the `EquipmentCalculatorService`.

#### Scenario: MASC weight calculation (IS)

- **WHEN** calculating Inner Sphere MASC weight
- **THEN** weight = round(tonnage / 20) to nearest whole ton
- **AND** criticalSlots = weight
- **AND** cost = tonnage × 1000 C-Bills
- **AND** example: 85t mech = 4 tons (4.25 rounds to 4), 90t mech = 5 tons (4.5 rounds to 5)
- **AND** calculation SHALL use `EquipmentCalculatorService.calculateProperties('masc-is', context)`

#### Scenario: MASC weight calculation (Clan)

- **WHEN** calculating Clan MASC weight
- **THEN** weight = round(tonnage / 25) to nearest whole ton
- **AND** criticalSlots = weight
- **AND** cost = tonnage × 1000 C-Bills
- **AND** calculation SHALL use `EquipmentCalculatorService.calculateProperties('masc-clan', context)`

#### Scenario: Supercharger weight calculation

- **WHEN** calculating Supercharger weight
- **THEN** weight = ceil(engineWeight / 10) rounded to 0.5 tons
- **AND** criticalSlots = 1 (fixed, does not vary)
- **AND** cost = engineWeight × 10000 C-Bills
- **AND** calculation SHALL use `EquipmentCalculatorService.calculateProperties('supercharger', context)`

#### Scenario: Supercharger placement restrictions

- **WHEN** placing Supercharger on mech
- **THEN** Supercharger MUST be adjacent to engine
- **AND** Supercharger MUST be in torso location

#### Scenario: Partial Wing weight calculation

- **WHEN** calculating Partial Wing weight
- **THEN** weight = mechTonnage × 0.05 rounded to 0.5 tons
- **AND** criticalSlots = 3 per side torso (6 total)
- **AND** cost = weight × 50000 C-Bills

#### Scenario: TSM cost calculation

- **WHEN** calculating Triple Strength Myomer cost
- **THEN** cost = mechTonnage × 16000 C-Bills
- **AND** weight = 0 (replaces standard myomer)
- **AND** criticalSlots = 6 distributed across torso/legs

#### Scenario: Enhancement recalculation on engine change

- **WHEN** engine rating or engine type changes
- **AND** MASC or Supercharger is equipped
- **THEN** enhancement weight and slots SHALL be recalculated
- **AND** equipment instances SHALL be updated with new values

### Requirement: Variable Equipment Context

The system SHALL provide calculation context for variable equipment.

#### Scenario: Context availability

- **WHEN** calculating variable equipment properties
- **THEN** context SHALL provide mechTonnage
- **AND** context SHALL provide engineRating
- **AND** context SHALL provide engineWeight
- **AND** context SHALL provide directFireWeaponTonnage

### Requirement: Heat MP Reduction

Heat SHALL reduce available walking movement points using the formula `floor(heat / 5)`. Available running and sprinting MP SHALL be re-derived from the heat-adjusted walk MP (`run = ceil(adjustedWalk * 1.5)`; `sprint = adjustedWalk * 2` without active MP boosters), never by subtracting the penalty from the pre-derived run or sprint values. Jump MP SHALL NOT be reduced by heat.

#### Scenario: Heat 9 reduces MP by 1

- **WHEN** a unit has heat level 9
- **THEN** available walking MP SHALL be reduced by `floor(9 / 5) = 1`
- **AND** available running MP SHALL be re-derived from the reduced walk MP

#### Scenario: Heat 15 reduces MP by 3

- **WHEN** a unit has heat level 15
- **THEN** available walking MP SHALL be reduced by `floor(15 / 5) = 3`
- **AND** available running MP SHALL be re-derived from the reduced walk MP

#### Scenario: Heat does not reduce MP below 0

- **WHEN** a unit with Walk 2 has heat level 15 (reduction of 3)
- **THEN** available Walk MP SHALL be 0 (not negative)
- **AND** the unit SHALL be unable to walk or run

#### Scenario: Run MP derives from heat-adjusted walk, not raw subtraction

- **WHEN** a unit with walk 5 and run 8 has heat level 10 (penalty 2)
- **THEN** available walk MP SHALL be 3
- **AND** available run MP SHALL be `ceil(3 * 1.5) = 5` (not `8 - 2 = 6`)

#### Scenario: Jump MP is heat-immune

- **WHEN** a unit with jump 4 has heat level 15 (penalty 3)
- **THEN** available jump MP SHALL remain 4

### Requirement: Movement Generates Heat

Movement SHALL generate heat per the canonical rules and add it to the unit's heat accumulator for the current turn.

#### Scenario: Walking adds 1 heat

- **GIVEN** a unit that walked any distance this turn
- **WHEN** movement resolves
- **THEN** +1 heat SHALL be added

#### Scenario: Running adds 2 heat

- **GIVEN** a unit that ran this turn
- **WHEN** movement resolves
- **THEN** +2 heat SHALL be added

#### Scenario: Jump heat is max(3, jumpMP used)

- **GIVEN** a unit that jumped using 5 jump MP
- **WHEN** movement resolves
- **THEN** +5 heat SHALL be added

#### Scenario: Minimum jump heat of 3

- **GIVEN** a unit that jumped using 2 jump MP
- **WHEN** movement resolves
- **THEN** +3 heat SHALL be added (clamped at 3)

#### Scenario: Stationary unit generates no movement heat

- **GIVEN** a unit that did not move
- **WHEN** movement resolves
- **THEN** no heat SHALL be added from movement

### Requirement: Heat Reduces Effective Movement

Effective walk MP SHALL be reduced by `floor(heat / 5)` each turn the unit has heat. Effective run and sprint MP SHALL be re-derived from the heat-adjusted walk MP (`run = ceil(adjustedWalk * 1.5)`; `sprint = adjustedWalk * 2` without active MP boosters). Effective jump MP SHALL NOT be reduced by heat.

#### Scenario: Heat 9 reduces effective MP by 1

- **GIVEN** a unit with walk 5, run 8, heat 9
- **WHEN** effective MP is computed
- **THEN** effective walk SHALL be 4
- **AND** effective run SHALL be `ceil(4 * 1.5) = 6`

#### Scenario: Heat 15 reduces effective MP by 3

- **GIVEN** a unit with walk 5, heat 15
- **WHEN** effective MP is computed
- **THEN** effective walk SHALL be 2

#### Scenario: TSM interaction

- **GIVEN** a unit with walk 5 and TSM active at heat 9
- **WHEN** effective MP is computed
- **THEN** effective walk SHALL be 6 (5 base + 2 TSM - 1 heat)

#### Scenario: Run derives from heat-adjusted walk at heat 10

- **GIVEN** a unit with walk 5, run 8, heat 10
- **WHEN** effective MP is computed
- **THEN** effective walk SHALL be 3
- **AND** effective run SHALL be `ceil(3 * 1.5) = 5` (not `8 - 2 = 6`)

#### Scenario: Jump MP unaffected by heat

- **GIVEN** a unit with walk 5, jump 5, heat 10
- **WHEN** effective MP is computed
- **THEN** effective jump SHALL remain 5

### Requirement: Terrain PSR Triggers

The movement system SHALL trigger piloting skill rolls when entering specific terrain types.

#### Scenario: Entering rubble triggers PSR

- **WHEN** a unit enters a rubble hex during movement
- **THEN** a PSR SHALL be triggered

#### Scenario: Running through rough terrain triggers PSR

- **WHEN** a unit running enters a rough terrain hex
- **THEN** a PSR SHALL be triggered

#### Scenario: Entering water triggers PSR

- **WHEN** a unit enters a water hex (depth 1+) during movement
- **THEN** a PSR SHALL be triggered

#### Scenario: Exiting water triggers PSR

- **WHEN** a unit exits a water hex (depth 1+) during movement
- **THEN** a PSR SHALL be triggered

### Requirement: Prone/Standing-Up Movement Costs

Standing up from prone SHALL cost the represented stand-up MP and require a
successful PSR unless represented unit rules make the stand-up automatic or
impossible.

#### Scenario: Playtest3 three-hit heavy-duty gyro stand-up remains rollable

- **GIVEN** `playtest_3` is enabled
- **AND** a prone Mek has a represented heavy-duty gyro with three gyro hits
- **WHEN** movement projection or committed movement evaluates a ground
  stand-up attempt
- **THEN** the destination SHALL remain reachable when the path is otherwise
  legal and within budget
- **AND** the projection SHALL expose a finite stand-up PSR target
- **AND** the projection SHALL include the represented heavy-duty gyro damage
  modifier
- **AND** committed movement SHALL resolve the same finite stand-up PSR instead
  of treating the gyro as destroyed

#### Scenario: Playtest3 four-hit heavy-duty gyro stand-up is impossible

- **GIVEN** `playtest_3` is enabled
- **AND** a prone Mek has a represented heavy-duty gyro with four gyro hits
- **WHEN** movement projection or committed movement evaluates a ground
  stand-up attempt
- **THEN** the destination SHALL be marked unreachable before commit
- **AND** the projection SHALL expose `Cannot stand with a destroyed gyro`
- **AND** committed movement SHALL keep the unit at its origin and prone
- **AND** committed movement SHALL NOT emit `UnitStood`

### Requirement: Shutdown Prevents Movement

A shutdown unit SHALL be unable to move during the movement phase.

#### Scenario: Shutdown unit cannot move

- **WHEN** a unit is in shutdown state during the movement phase
- **THEN** the unit SHALL NOT be permitted to move
- **AND** the unit SHALL skip the movement phase entirely

#### Scenario: Shutdown unit remains in place

- **WHEN** a shutdown unit's movement phase begins
- **THEN** the unit SHALL remain in its current hex
- **AND** movement type SHALL be set to "Stationary"

### Requirement: Movement Calculations Hook

The system SHALL provide a React hook for deriving movement statistics from unit configuration.

**Source**: `src/hooks/useMovementCalculations.ts:131-193`

#### Scenario: Compute Walk/Run MP from engine rating and tonnage

- **GIVEN** a unit with tonnage 50 and engine rating 200
- **WHEN** useMovementCalculations is called
- **THEN** walkMP SHALL be 4 (floor(200 / 50))
- **AND** runMP SHALL be 6 (ceil(4 × 1.5))

#### Scenario: Compute valid Walk MP range from tonnage

- **GIVEN** a unit with tonnage 50
- **WHEN** useMovementCalculations is called
- **THEN** walkMPRange.min SHALL be 1 (ceil(10 / 50) = 1)
- **AND** walkMPRange.max SHALL be 8 (floor(400 / 50) = 8)

#### Scenario: Compute max Jump MP for standard jump jets

- **GIVEN** a unit with walkMP 4 and jumpJetType STANDARD
- **WHEN** useMovementCalculations is called
- **THEN** maxJumpMP SHALL be 4 (standard jets limited to walk MP)

#### Scenario: Compute max Jump MP for improved jump jets

- **GIVEN** a unit with walkMP 4 and jumpJetType IMPROVED
- **WHEN** useMovementCalculations is called
- **THEN** maxJumpMP SHALL be 6 (improved jets can reach run MP = ceil(4 × 1.5))

#### Scenario: Compute enhanced max Run MP with MASC

- **GIVEN** a unit with walkMP 4 and enhancement MASC
- **WHEN** useMovementCalculations is called
- **THEN** maxRunMP SHALL be 8 (floor(4 × 2.0) = 8)

#### Scenario: Compute enhanced max Run MP with TSM

- **GIVEN** a unit with walkMP 4 and enhancement TSM
- **WHEN** useMovementCalculations is called
- **THEN** maxRunMP SHALL be 7 (floor(4 × 1.5) + 1 = 7)

#### Scenario: No enhanced max Run MP without enhancement

- **GIVEN** a unit with walkMP 4 and enhancement null
- **WHEN** useMovementCalculations is called
- **THEN** maxRunMP SHALL be undefined

#### Scenario: Detect max engine rating

- **GIVEN** a unit with engine rating 400
- **WHEN** useMovementCalculations is called
- **THEN** isAtMaxEngineRating SHALL be true

#### Scenario: Clamp Walk MP to valid range

- **GIVEN** a unit with tonnage 50 (valid range 1-8)
- **WHEN** clampWalkMP(10) is called
- **THEN** result SHALL be 8 (clamped to max)

#### Scenario: Clamp Jump MP to max allowed

- **GIVEN** a unit with walkMP 4 and jumpJetType STANDARD (maxJumpMP = 4)
- **WHEN** clampJumpMP(6) is called
- **THEN** result SHALL be 4 (clamped to maxJumpMP)

#### Scenario: Calculate engine rating for desired Walk MP

- **GIVEN** a unit with tonnage 50
- **WHEN** getEngineRatingForWalkMP(5) is called
- **THEN** result SHALL be 250 (50 × 5)

### Requirement: Engine Rating Constraints

Engine rating SHALL be constrained to the range 10-400 per BattleTech TechManual.

**Source**: `src/hooks/useMovementCalculations.ts:26-29`

#### Scenario: Minimum engine rating

- **WHEN** calculating valid Walk MP range
- **THEN** minimum engine rating SHALL be 10

#### Scenario: Maximum engine rating

- **WHEN** calculating valid Walk MP range
- **THEN** maximum engine rating SHALL be 400

#### Scenario: Walk MP range for 100-ton unit

- **GIVEN** a unit with tonnage 100
- **WHEN** calculating valid Walk MP range
- **THEN** walkMPRange.min SHALL be 1 (ceil(10 / 100) = 1)
- **AND** walkMPRange.max SHALL be 4 (floor(400 / 100) = 4)

### Requirement: Movement Enhancement Effects

The system SHALL calculate enhanced maximum Run MP based on active movement enhancements.

**Source**: `src/utils/construction/movementCalculations.ts:42-82`

#### Scenario: MASC enhancement

- **GIVEN** a unit with walkMP 4 and MASC equipped
- **WHEN** calculating enhanced max Run MP
- **THEN** runMultiplierBonus SHALL be 0.5
- **AND** maxRunMP SHALL be floor(4 × 2.0) = 8

#### Scenario: Supercharger enhancement

- **GIVEN** a unit with walkMP 4 and Supercharger equipped
- **WHEN** calculating enhanced max Run MP
- **THEN** runMultiplierBonus SHALL be 0.5
- **AND** maxRunMP SHALL be floor(4 × 2.0) = 8

#### Scenario: TSM enhancement

- **GIVEN** a unit with walkMP 4 and TSM equipped
- **WHEN** calculating enhanced max Run MP
- **THEN** flatMPBonus SHALL be 1
- **AND** maxRunMP SHALL be floor(4 × 1.5) + 1 = 7

#### Scenario: Multiple enhancements (MASC + TSM)

- **GIVEN** a unit with walkMP 4, MASC, and TSM equipped
- **WHEN** calculating enhanced max Run MP
- **THEN** runMultiplierBonus SHALL be 0.5
- **AND** flatMPBonus SHALL be 1
- **AND** maxRunMP SHALL be floor(4 × 2.0) + 1 = 9

### Requirement: Hook Memoization

The hook SHALL memoize all computed values to prevent unnecessary recalculations.

**Source**: `src/hooks/useMovementCalculations.ts:137-180`

#### Scenario: Memoize walkMP

- **GIVEN** a unit with engineRating and tonnage
- **WHEN** useMovementCalculations is called multiple times with same inputs
- **THEN** walkMP SHALL be computed only once (useMemo dependency: [engineRating, tonnage])

#### Scenario: Memoize runMP

- **GIVEN** a unit with walkMP
- **WHEN** useMovementCalculations is called multiple times with same walkMP
- **THEN** runMP SHALL be computed only once (useMemo dependency: [walkMP])

#### Scenario: Memoize maxRunMP

- **GIVEN** a unit with walkMP and enhancement
- **WHEN** useMovementCalculations is called multiple times with same inputs
- **THEN** maxRunMP SHALL be computed only once (useMemo dependency: [enhancement, walkMP])

#### Scenario: Memoize helper functions

- **GIVEN** a unit with tonnage
- **WHEN** useMovementCalculations is called multiple times with same tonnage
- **THEN** getEngineRatingForWalkMP, clampWalkMP, clampJumpMP SHALL be stable references

### Requirement: Aerospace 2D Simplified Movement

Aerospace units SHALL move under a 2D-simplified flight model when `scenarioOptions.aerospaceMode === '2d-simplified'` (legacy default). When `scenarioOptions.aerospaceMode === '3d-tactical'` (new), the 3D thrust/velocity/altitude rules in `aerospace-deployment` SHALL apply instead, and this 2D rule SHALL NOT be used.

#### Scenario: 2D-simplified mode — legacy flying unit range

- **GIVEN** an ASF with safeThrust 6 in a scenario with `aerospaceMode: '2d-simplified'`
- **WHEN** computing legal movement for the turn
- **THEN** the unit SHALL be allowed to move up to `2 × safeThrust = 12 hexes`
- **AND** the path SHALL be a straight line from the current hex plus at most one ≤ 60° turn

#### Scenario: 2D-simplified mode — no altitude tracking

- **GIVEN** any flying unit in a `'2d-simplified'` scenario
- **WHEN** reading combat state
- **THEN** the unit SHALL NOT have an altitude property in use
- **AND** line-of-sight SHALL always treat flying units as "above the board"

#### Scenario: 2D-simplified mode — reaching board edge exits unit

- **GIVEN** a flying unit whose path reaches a board-edge hex in `'2d-simplified'` mode
- **WHEN** movement is resolved
- **THEN** an `AerospaceExited` event SHALL fire
- **AND** the unit SHALL enter off-map state for the scenario-defined return delay (default 2 turns)

#### Scenario: 2D-simplified mode — re-entry from off-map

- **GIVEN** a flying unit in off-map state whose return delay has elapsed
- **WHEN** its owner chooses a board-edge re-entry hex
- **THEN** an `AerospaceEntered` event SHALL fire
- **AND** the unit SHALL resume movement with the facing it had at exit

#### Scenario: 3D-tactical mode — this 2D rule does NOT apply

- **GIVEN** a scenario with `aerospaceMode: '3d-tactical'`
- **WHEN** an aerospace unit's movement resolves
- **THEN** the rules in `aerospace-deployment` SHALL apply
- **AND** this `Aerospace 2D Simplified Movement` rule SHALL NOT be used for that unit

### Requirement: Fuel Consumption per Turn

Flying units SHALL consume fuel equal to the thrust used each turn.

#### Scenario: Fuel burn

- **GIVEN** an ASF that moves its full 2 × safeThrust during a turn
- **WHEN** end-of-turn cleanup runs
- **THEN** fuel points SHALL decrease by the thrust actually used that turn
- **AND** when fuel reaches 0 a `FuelDepleted` event SHALL fire
- **AND** the unit SHALL leave the board at the next movement phase (cannot re-enter this scenario)

### Requirement: Fly-Over Strafe Movement

The system SHALL allow a flying unit to declare a strafe path during movement, applying attacks to ground units in the path hexes. The base +2 to-hit penalty SHALL apply in 2D-simplified mode; in 3D-tactical mode (`aerospaceMode === '3d-tactical'`), the altitude-tier modifier (low +0, med +1, high +2) from `aerospace-deployment → Air-to-Ground Combat` SHALL be added on top of the base +2.

#### Scenario: 2D-simplified strafe — base +2 only

- **GIVEN** an ASF in `'2d-simplified'` mode strafing 4 hexes, 2 of which contain enemy ground units
- **WHEN** the player declares strafe on those hexes
- **THEN** Nose or Wing weapons SHALL fire at ground units in those hexes during movement
- **AND** each strafed shot SHALL add +2 to-hit penalty
- **AND** an `AerospaceFlyOver` event SHALL record affected hexes and damage applied

#### Scenario: 3D-tactical strafe — base +2 + altitude modifier

- **GIVEN** an ASF at altitude 8 (high tier) in `'3d-tactical'` mode strafing 2 ground hexes
- **WHEN** the player declares strafe
- **THEN** each strafed shot SHALL add +2 base + 2 (high altitude) = +4 to-hit penalty
- **AND** an `AerospaceAirToGroundAttack` event SHALL fire (per `aerospace-deployment`) instead of the legacy `AerospaceFlyOver`

#### Scenario: 3D-tactical strafe at low altitude — minimal penalty

- **GIVEN** an ASF at altitude 1 (low tier) in `'3d-tactical'` mode strafing a ground hex
- **WHEN** the player declares strafe
- **THEN** the to-hit penalty SHALL be +2 base + 0 (low altitude) = +2
- **AND** the per-attack to-hit SHALL match the 2D-simplified penalty in this special case

### Requirement: Planned Movement UI Projection

The movement system SHALL expose a `plannedMovement` projection shape on the
gameplay store that represents the player's in-progress (uncommitted)
movement plan for a selected unit, so UI surfaces can render path previews
and facing pickers without mutating session state.

#### Scenario: Planned movement records destination, path, and facing

- **GIVEN** a selected Player-side unit during Movement phase
- **WHEN** the player hovers a reachable hex and commits it as destination
- **THEN** `plannedMovement` SHALL contain `unitId`, `destination`, `path`,
  `mpType`, and `facing`
- **AND** `facing` SHALL default to the travel direction of the final path
  segment

#### Scenario: Planned movement cleared on phase exit

- **GIVEN** `plannedMovement` is set for the current Movement phase
- **WHEN** the phase transitions to Weapon Attack
- **THEN** `plannedMovement` SHALL be cleared to `null`

#### Scenario: Planned movement cleared on deselection

- **GIVEN** `plannedMovement` is set for unit A
- **WHEN** the player selects unit B
- **THEN** `plannedMovement` for A SHALL be cleared
- **AND** the store SHALL hold at most one `plannedMovement` at a time

### Requirement: Reachable Hex Derivation by MP Type

The movement system SHALL provide a `deriveReachableHexes(unit, mpType)`
function that returns every hex reachable with the given movement type
(Walk, Run, Jump), including the MP cost to each hex, using the existing A*
pathfinder.

#### Scenario: Imported unit height feeds bridge clearance

- **GIVEN** a represented unit has an explicit imported entity height or a
  source-derived entity height for a supported Mek, VTOL, tank, small craft,
  dropship, or conventional infantry mount class
- **AND** LAM and QuadVee conversion-mode data, when represented, can change the
  source-derived entity height
- **AND** represented conventional infantry mount height, beast-size, or
  MegaMek mount identity data can source-derive the infantry entity height
- **AND** later runtime state may override the imported height directly, switch
  a LAM/QuadVee conversion mode, or mount/dismount conventional infantry
- **AND** the unit's movement capability is used for movement projection
- **WHEN** naval, hydrofoil, or submarine bridge-clearance movement is projected
  across represented water and bridge terrain
- **THEN** the projection SHALL use the runtime-resolved entity height, falling
  back to the imported entity height when no runtime override is present, for
  the bridge-clearance decision
- **AND** the committed movement validation SHALL reject or accept the same
  supplied path with the same bridge-clearance result

### Requirement: Movement Commit Event Emission

The movement system SHALL, on player-confirmed movement commit, append a
`MovementLocked` event to the session event stream whose payload contains
the committed path, final facing, and declared MP type.

#### Scenario: Commit path emits MovementLocked event

- **GIVEN** a valid `plannedMovement` for a Player-side unit
- **WHEN** the player clicks "Commit Move"
- **THEN** a `MovementLocked` event SHALL be appended with
  `{unitId, path, facing, mpType}`
- **AND** the unit's position SHALL update to the path's terminal hex
- **AND** the unit's facing SHALL update to the planned facing

#### Scenario: Commit with invalid destination rejected

- **GIVEN** a `plannedMovement` whose destination is now unreachable
  because an intervening event blocked the path
- **WHEN** the player clicks "Commit Move"
- **THEN** the commit SHALL be rejected
- **AND** no `MovementLocked` event SHALL be appended
- **AND** an error toast `"Destination no longer reachable"` SHALL
  display

### Requirement: Movement Animation Replay Backfill

The movement event consumers (animation layer, replay) SHALL handle
legacy event streams that lack full path data without crashing, so
older sessions remain replayable after the path-bearing event
contract (`MovementLocked` / `MovementCommitted`) lands.

#### Scenario: Backfill for legacy events

- **GIVEN** a replay stream with older events that only store
  destination
- **WHEN** the animation layer plays them back
- **THEN** the animation SHALL use an instant-snap fallback
- **AND** no crash SHALL occur from missing path data

### Requirement: Movement Phase Step Chain Emission

The simulation runner SHALL emit every committed move as a `movement_declared` event whose payload carries a `steps` array — the chain of micro-moves the unit executed in order. Each entry in the array SHALL be one of the discriminated `IMovementStep` variants:

- `'forward'` — straight movement (FORWARDS or BACKWARDS); carries `from`, `to`, `mpCost`, `terrainEntered`, `elevationDelta`, and a `direction: 'forward' | 'backward'` discriminator.
- `'turn'` — facing change (TURN_LEFT or TURN_RIGHT); carries `at`, `fromFacing`, `toFacing`, `mpCost`.
- `'lateral'` — sideslip (LATERAL_LEFT, LATERAL_RIGHT, LATERAL_LEFT_BACKWARDS, LATERAL_RIGHT_BACKWARDS); carries `from`, `to`, `mpCost`, `direction`.
- `'jump'` — jump segment (one event per START_JUMP committed); carries `from`, `to`, `mpCost`, `terrainEntered`.
- `'standUp'` — GET_UP; carries `at`, `mpCost` (typically 2), `psrTriggered: boolean`.
- `'goProne'` — voluntary prone; carries `at`, `mpCost`.
- `'chargeDeclared'` — CHARGE physical-attack declaration handoff; carries `at`, `targetId`, `straightLineHexes`.
- `'dfaDeclared'` — DFA physical-attack declaration handoff; carries `at`, `targetId`, `jumpHeight`.
- `'shakeOffSwarm'` — SHAKE_OFF_SWARMERS; carries `at`, `psrTriggered: boolean`.

Every step SHALL include `index: number` (0-based ordinal within the move) so consumers can correlate per-step PSR events back to the originating step.

The `steps` array is OPTIONAL on `IMovementDeclaredPayload` for back-compat — NDJSON event streams written before this change SHALL replay unchanged.

The runner MAY skip emitting a step type that is not yet implemented in the engine (e.g. SHAKE_OFF_SWARMERS in early scenarios), but SHALL NOT emit a step type with a kind discriminator that is not in the `IMovementStep` union.

#### Scenario: A walk-only move emits forward steps and turn steps in commit order

- **GIVEN** a unit committing a 5-MP walk that consists of: forward 2 hexes, turn right, forward 2 hexes, turn right, forward 1 hex
- **WHEN** the runner emits the `movement_declared` event
- **THEN** `payload.steps` SHALL be exactly:
  ```
  [{kind:'forward', index:0, ...}, {kind:'forward', index:1, ...},
   {kind:'turn', index:2, ...},
   {kind:'forward', index:3, ...}, {kind:'forward', index:4, ...},
   {kind:'turn', index:5, ...},
   {kind:'forward', index:6, ...}]
  ```
- **AND** the sum of `step.mpCost` SHALL equal `payload.mpUsed`

#### Scenario: A jump move emits a single jump step (not a chain of forward steps)

- **GIVEN** a unit jumping 4 hexes from `(q=0, r=0)` to `(q=4, r=0)` for 4 MP
- **WHEN** the runner emits the `movement_declared` event
- **THEN** `payload.steps` SHALL contain exactly one entry with `kind: 'jump'`
- **AND** that entry's `from` and `to` SHALL match the move's `from` and `to`
- **AND** that entry's `mpCost` SHALL equal `payload.mpUsed`
- **AND** `payload.movementType` SHALL be `'jump'`

#### Scenario: A charge declaration produces a chargeDeclared step at the end of the chain

- **GIVEN** a unit declaring a charge attack against opponent-1 at the end of a 3-hex straight-line forward move
- **WHEN** the runner emits the `movement_declared` event
- **THEN** the last entry in `payload.steps` SHALL have `kind: 'chargeDeclared'`
- **AND** that entry's `targetId` SHALL be `'opponent-1'`
- **AND** that entry's `straightLineHexes` SHALL be `3`

#### Scenario: A stand-up step records its MP cost and PSR trigger

- **GIVEN** a prone unit attempting to stand
- **WHEN** the runner emits the `movement_declared` event
- **THEN** `payload.steps` SHALL begin with a `kind: 'standUp'` entry
- **AND** that entry's `mpCost` SHALL be 2 (per Total Warfare Errata)
- **AND** that entry's `psrTriggered` SHALL be `true` (the AttemptStand PSR fires regardless of stand outcome)

### Requirement: Movement Decomposition Fields

Every `movement_declared` event SHALL include four optional decomposition fields summarizing the chain:

- `hexesMoved: number` — total hex transitions (`path.length - 1`); equals the count of forward + lateral + jump steps that result in a hex-position change.
- `straightHexes: number` — number of hexes entered without a facing change in the same step (forward + backward + lateral, excluding turns and stand-up / go-prone steps).
- `turningMpCost: number` — `mpUsed - straightHexes - jumpMpCost - specialStepMpCost`; the residual MP that went to facing changes only.
- `netDisplacement: number` — `hexDistance(from, to)` computed via the existing axial-distance utility; equals the straight-line distance from start to end regardless of path.

These fields SHALL be derived deterministically from the `steps` array when both are present. When `steps` is omitted (legacy stream), consumers MAY treat the four fields as the only available decomposition.

#### Scenario: Decomposition fields satisfy the conservation invariant

- **GIVEN** a `movement_declared` event with `mpUsed: 5`, `straightHexes: 4`, `turningMpCost: 1`, no jump steps
- **WHEN** consumers read the event
- **THEN** `straightHexes + turningMpCost` SHALL equal `mpUsed`
- **AND** `straightHexes` SHALL equal the count of `kind: 'forward' | 'backward' | 'lateral'` entries in `payload.steps`

#### Scenario: Net displacement equals hexDistance regardless of path

- **GIVEN** a unit moving from `(q=0, r=0)` to `(q=3, r=0)` via a winding path of 5 hex transitions
- **WHEN** the runner emits the event
- **THEN** `payload.hexesMoved` SHALL be 5
- **AND** `payload.netDisplacement` SHALL be 3 (= `hexDistance({q:0,r:0}, {q:3,r:0})`)

### Requirement: Hex Coordinate Board Label Utility

The hex-math utility module (`src/utils/gameplay/hexMath.ts`) SHALL export a function `coordToBoardLabel(coord: IHexCoordinate): string` that converts an axial `(q, r)` coordinate to a MegaMek-standard 4-digit `NNNN` board-label string where the first two digits are the 1-indexed column and the last two digits are the 1-indexed row, both using `String.prototype.padStart(2, '0')` for zero-padding.

The function SHALL be the inverse of the existing `convertOffsetToAxial(col, row)` in `src/lib/parsers/megaMekBoard.ts:141` so that round-tripping is identity over the valid coordinate range.

#### Scenario: Axial origin maps to 4-digit `0101`

- **GIVEN** an axial coordinate `{q: 0, r: 0}`
- **WHEN** `coordToBoardLabel` is called
- **THEN** the return value SHALL be `'0101'`

#### Scenario: A typical board hex round-trips through axial and back

- **GIVEN** a MegaMek board hex at column 12, row 7 (`'1207'`)
- **AND** the axial coordinate produced by `convertOffsetToAxial(12, 7)`
- **WHEN** `coordToBoardLabel` is called on that axial coordinate
- **THEN** the return value SHALL be `'1207'`

### Requirement: Destroyed Gyro Nontracked Movement Projection

Movement projection and movement commit validation SHALL reject represented
non-prone destroyed-gyro movement when the active movement mode is not tracked
or wheeled.

#### Scenario: Standing destroyed-gyro Mek cannot use ordinary movement

- **GIVEN** a non-prone unit has represented destroyed-gyro damage
- **AND** the selected movement mode resolves to ordinary walk, run, jump, or
  another non-tracked/non-wheeled mode
- **WHEN** the player previews or commits movement to a destination hex
- **THEN** the destination SHALL be invalid
- **AND** the projection and commit rejection SHALL explain that destroyed gyro
  movement only permits tracked or wheeled movement.

#### Scenario: Tracked and wheeled destroyed-gyro movement remains legal

- **GIVEN** a non-prone unit has represented destroyed-gyro damage
- **AND** the active movement capability resolves to tracked or wheeled
  movement
- **WHEN** the player previews and commits a legal destination
- **THEN** the destination SHALL remain reachable when terrain and MP allow it
- **AND** committed movement SHALL use the same MP/path outcome as the preview.

### Requirement: Movement Declaration Captures Go-Prone Posture Attempts

The movement event model SHALL capture same-hex hull-down `GO_PRONE`
posture attempts as replay-safe movement declarations.

#### Scenario: Go-prone declaration carries posture metadata

- **GIVEN** a hull-down Mek-style unit commits the go-prone posture action
- **WHEN** the movement event is serialized
- **THEN** the `MovementDeclared` payload SHALL include `goProneAttempt: true`
- **AND** the payload SHALL include a `goProne` movement step at the unit's
  current hex with `mpCost: 0`
- **AND** the declaration SHALL preserve zero hex displacement and zero
  movement heat.

### Requirement: Movement Declaration Captures Hull-Down Entry Attempts

The movement event model SHALL capture same-hex standing `HULL_DOWN` posture
attempts as replay-safe movement declarations.

#### Scenario: Hull-down entry declaration carries posture metadata

- **GIVEN** a standing Mek-style unit commits the hull-down posture action
- **WHEN** the movement event is serialized
- **THEN** the `MovementDeclared` payload SHALL include
  `hullDownEntryAttempt: true`
- **AND** the payload SHALL include a `hullDown` movement step at the unit's
  current hex with the entry MP cost
- **AND** the declaration SHALL preserve zero hex displacement and walking
  movement heat.

### Requirement: Prone Hull-Down Entry Uses Source-Backed Location Costs

Movement declaration SHALL price a prone Mek-style unit's `HULL_DOWN` posture
entry from represented per-location leg/support damage.

#### Scenario: Prone hull-down entry pays actuator and hip costs

- **GIVEN** a prone Mek-style unit has represented actuator critical damage on
  its support locations
- **WHEN** it commits the hull-down posture action
- **THEN** the movement declaration SHALL stay in the current hex/facing
- **AND** the declaration SHALL include `hullDownEntryAttempt: true`
- **AND** the hull-down step MP cost SHALL be 1 MP plus one MP per represented
  non-hip leg actuator crit and one MP per represented hip crit
- **AND** replay SHALL clear prone and set hull-down without emitting a stand-up
  PSR.

#### Scenario: Destroyed support location blocks prone hull-down entry

- **GIVEN** a prone Mek-style unit has a destroyed required support location
- **WHEN** it attempts the hull-down posture action
- **THEN** no movement declaration SHALL be emitted
- **AND** movement invalid metadata SHALL report an impossible-cost 99 MP
  support-location blocker.

### Requirement: Automatic WiGE Landing

Represented positive-altitude WiGE movement SHALL apply MegaMek's automatic
landing rule when a WiGE vehicle, Glider ProtoMek, or LAM AirMek moves below
its source-backed minimum airborne distance.

#### Scenario: Prior movement distance contributes to automatic WiGE landing

- **GIVEN** a represented positive-altitude WiGE unit has already moved hexes
  this turn
- **WHEN** the player previews or commits another legal WiGE movement segment
- **THEN** the automatic landing minimum-distance check SHALL count both the
  represented hexes already moved this turn and the currently projected path
- **AND** a unit whose accumulated distance reaches the source-backed minimum
  SHALL remain airborne
- **AND** a unit whose accumulated distance stays below the source-backed
  minimum SHALL receive the same automatic landing projection and runtime state
  patch as a one-segment short move.

#### Scenario: Hover-style represented movement stays airborne

- **GIVEN** a represented positive-altitude WiGE unit can use a hover-style
  movement mode
- **WHEN** the player previews or commits a legal hover-style movement segment
- **THEN** the automatic WiGE landing helper SHALL NOT require a landing
- **AND** the runtime movement command SHALL NOT append an automatic WiGE
  landing state patch for that hover-style movement.

### Requirement: Movement Terrain And Elevation Costs

Movement cost calculation SHALL apply source-backed terrain and elevation MP
costs for represented unit movement modes while preserving preview and commit
validation agreement.

#### Scenario: Directional cliff metadata distinguishes sheer cliffs from hills

- **GIVEN** a represented map hex has terrain-feature metadata identifying
  cliff-top exits toward one or more adjacent hexes
- **WHEN** a unit moves across an edge not listed in that cliff-top metadata
- **THEN** movement cost and legality SHALL follow ordinary non-cliff elevation
  rules
- **AND** the system SHALL NOT infer sheer-cliff behavior from elevation delta
  alone.

#### Scenario: WiGE pays the sheer-cliff ascent surcharge

- **GIVEN** a represented WiGE mover crosses upward into a destination hex whose
  cliff-top metadata exits toward the source hex
- **WHEN** the player previews or commits that movement
- **THEN** movement cost SHALL include the source-backed +1 MP sheer-cliff
  ascent surcharge
- **AND** preview/pathfinding and committed movement validation SHALL use the
  same cost.

#### Scenario: Vehicles cannot ascend an encoded sheer cliff without road cover

- **GIVEN** a represented tracked, wheeled, or hover vehicle attempts to move
  upward into a destination hex whose cliff-top metadata exits toward the source
  hex
- **AND** the destination does not have a pavement, paved-road, or bridge
  surface that cancels cliff effects for road-capable movement
- **WHEN** the player previews or commits that movement
- **THEN** the movement SHALL be blocked with a terrain-blocked reason before
  commit.

### Requirement: Integrated Movement Projection Agreement

Movement projection SHALL represent the same destination legality, MP cost,
terrain cost, elevation cost, heat impact, stand-up state, and blocked reason
that committed movement validation and resolution will enforce for represented
unit movement modes. Turning and facing-change MP SHALL be priced identically
by the projection and by committed movement validation for the same path, and
jump candidate selection SHALL agree with engine jump legality. Agreement SHALL
be enforced by an executable parametrized agreement suite, and any
`validatorDisagreement` diagnostic raised by committed movement validation
SHALL be a test-failing condition for represented movement modes.

#### Scenario: Represented movement modes stay preview/commit aligned

- **GIVEN** a represented unit previews walk, run, jump, vehicle-style, VTOL,
  WiGE, naval, hover, tracked, UMU, infantry, prone, or stand-up movement
- **WHEN** the projection marks a destination legal, costly, blocked, or
  unreachable
- **THEN** the committed movement path for the unchanged destination SHALL spend
  the same MP and heat or reject with the same reason
- **AND** terrain and elevation contributors SHALL remain inspectable by the
  player before commit.

#### Scenario: Turning MP priced identically by projection and commit validation

- **GIVEN** a represented ground unit previews a bent movement path whose
  committed validation charges path-alignment or terminal facing-change MP
- **WHEN** the reachability projection derives the MP cost for that destination
- **THEN** the projected MP cost SHALL include the same turning charges computed
  by the shared turning-cost function that committed movement validation applies
- **AND** a destination whose turning charges exceed the remaining MP SHALL be
  projected unreachable rather than discovered illegal at commit.

#### Scenario: Jump candidate gate agrees with engine jump legality

- **GIVEN** a represented unit previews jump movement
- **WHEN** jump candidate hexes are derived for the projection
- **THEN** every hex projected jump-reachable SHALL be accepted by committed
  jump validation for the same unit state, including represented elevation,
  clearance, occupancy/stacking, posture, and availability gates
- **AND** every hex rejected by committed jump validation SHALL NOT be projected
  jump-reachable
- **AND** any distance pre-filter SHALL only ever exclude hexes that committed
  validation would also reject
- **AND** prohibited landing-terrain support SHALL be listed as not represented
  unless and until committed jump validation implements that gate.

#### Scenario: Validator disagreement is a failing condition in the agreement suite

- **GIVEN** the parametrized movement agreement suite runs a represented
  movement mode across the shared tactical-map scenario fixtures
- **WHEN** committed movement validation produces any `validatorDisagreement`
  diagnostic for a projected destination
- **THEN** the agreement suite SHALL fail
- **AND** production commit behavior SHALL remain projection-authoritative with
  no player-facing hard failure.

#### Scenario: Unsupported agreement modes are enumerated, not skipped

- **GIVEN** a movement mode has no scenario fixture or no represented runtime
  support in the agreement suite
- **WHEN** the agreement suite enumerates its mode coverage
- **THEN** that mode SHALL appear in an explicit unsupported-agreement-mode list
  asserted by the suite
- **AND** removing runtime support for a previously covered mode SHALL fail the
  suite rather than silently shrinking coverage.

### Requirement: Movement Declaration Runtime State Agreement

Committed positive-altitude WiGE-style movement SHALL replay the automatic
landing state transition when MegaMek's short-distance landing rule applies, so
post-movement map projection, combat modifiers, and replay state all observe
the landed unit state.

#### Scenario: Short WiGE movement commits automatic landing

- **GIVEN** a positive-altitude WiGE-style unit commits a non-jump movement path
  shorter than the source-backed minimum airborne distance
- **AND** the unit did not use represented altitude-control/takeoff steps during
  this movement declaration
- **WHEN** the engine accepts the movement declaration
- **THEN** it SHALL append a replayable runtime movement-state change that
  clears the represented WiGE altitude after the movement declaration
- **AND** subsequent movement projection SHALL no longer treat the unit as
  positive-altitude airborne.

#### Scenario: Glider ProtoMek uses four-hex minimum distance

- **GIVEN** a positive-altitude Glider ProtoMek commits represented WiGE
  movement
- **WHEN** it moves four or more hexes without jumping or altitude-control
  takeoff steps
- **THEN** the automatic landing runtime state SHALL NOT be emitted.

### Requirement: Shared Per-Turn Movement Reset

The reducer and simulation runner SHALL use one movement-owned
`resetPerTurnMovementState` function. At a new turn it SHALL reset movement
type to Stationary, hexes moved to zero, backward movement, mechanical jump
booster use, evade state, evasion bonus, and sprint state. It SHALL remove
pending conversion and altitude-control step counts and MP costs. Optional
inactive flags MAY remain absent. It SHALL preserve position, posture,
equipment, and accumulated heat.

#### Scenario: Prior movement does not affect a skipped next turn

- **GIVEN** a unit ran, jumped, sprinted, or evaded in turn one
- **WHEN** either execution path starts turn two and the unit skips movement
- **THEN** prior movement SHALL generate no turn-two movement heat
- **AND** its prior movement, evasion, and sprint SHALL add no turn-two to-hit modifiers
- **AND** pending conversion and altitude costs SHALL be absent

### Requirement: Booster Counters Advance Once Per Turn

At a new turn the shared reset SHALL advance each previously active MASC
and supercharger prior-use counter by one, up to the represented maximum
of six, and clear its active flag. An idle booster SHALL decay by two on
the first turn after escalation and by one subsequently, never below zero.
The reducer SHALL advance counters once for a genuine turn boundary;
same-turn Movement entry and repeated turn-start events SHALL NOT advance
them. The runner SHALL advance them once per `resetTurnState` invocation.

#### Scenario: Used boosters escalate and then recover independently

- **GIVEN** MASC and supercharger have independent prior-use counts
- **WHEN** a used turn ends and either execution path starts the next turn
- **THEN** only the active boosters SHALL escalate and all active flags SHALL clear
- **AND** after an idle turn the escalated counters SHALL decay by two

#### Scenario: Both event forms cannot double-advance a counter

- **GIVEN** the reducer already applied TurnStarted for turn two
- **WHEN** it receives a repeated TurnStarted or PhaseChanged into Initiative
- **AND** subsequently enters Movement in turn two
- **THEN** neither booster counter SHALL advance again

## Data Model Requirements

### JumpJetType

Jump jet type enumeration.

**Source**: `src/utils/construction/movementCalculations.ts:87-91`

```typescript
enum JumpJetType {
  STANDARD = 'Standard',
  IMPROVED = 'Improved',
  MECHANICAL = 'Mechanical Jump Boosters',
}
```

### MovementEnhancementType

Movement enhancement type enumeration.

**Source**: `src/types/construction/MovementEnhancement.ts`

```typescript
enum MovementEnhancementType {
  MASC = 'masc',
  TSM = 'tsm',
  SUPERCHARGER = 'supercharger',
}
```

### MIN_ENGINE_RATING

Minimum engine rating constant.

**Source**: `src/hooks/useMovementCalculations.ts:29`

```typescript
const MIN_ENGINE_RATING = 10;
```

### MAX_ENGINE_RATING

Maximum engine rating constant per BattleTech TechManual.

**Source**: `src/hooks/useMovementCalculations.ts:26`

```typescript
const MAX_ENGINE_RATING = 400;
```

### MovementCalculationsInput

Input parameters for movement calculations hook.

**Source**: `src/hooks/useMovementCalculations.ts:35-46`

```typescript
interface MovementCalculationsInput {
  /** Unit tonnage */
  readonly tonnage: number;
  /** Current engine rating */
  readonly engineRating: number;
  /** Current jump MP */
  readonly jumpMP: number;
  /** Jump jet type */
  readonly jumpJetType: JumpJetType;
  /** Movement enhancement (MASC, TSM, etc.) */
  readonly enhancement: MovementEnhancementType | null;
}
```

### MovementCalculationsResult

Result object returned by movement calculations hook.

**Source**: `src/hooks/useMovementCalculations.ts:48-67`

```typescript
interface MovementCalculationsResult {
  /** Current Walk MP (derived from engine rating / tonnage) */
  readonly walkMP: number;
  /** Current Run MP (ceil of walk × 1.5) */
  readonly runMP: number;
  /** Valid Walk MP range for this tonnage */
  readonly walkMPRange: { min: number; max: number };
  /** Maximum Jump MP based on walk MP and jump jet type */
  readonly maxJumpMP: number;
  /** Enhanced max Run MP when enhancement is active (undefined if no enhancement) */
  readonly maxRunMP: number | undefined;
  /** Whether engine is at maximum rating (400) */
  readonly isAtMaxEngineRating: boolean;
  /** Calculate new engine rating for a given Walk MP */
  readonly getEngineRatingForWalkMP: (walkMP: number) => number;
  /** Clamp Walk MP to valid range */
  readonly clampWalkMP: (walkMP: number) => number;
  /** Clamp Jump MP to valid range */
  readonly clampJumpMP: (jumpMP: number) => number;
}
```

### MovementModifiers

Movement enhancement modifiers.

**Source**: `src/utils/construction/movementCalculations.ts:35-40`

```typescript
interface MovementModifiers {
  /** Bonus added to base 1.5x run multiplier (e.g., MASC adds 0.5 for 2.0x total) */
  readonly runMultiplierBonus: number;
  /** Flat MP added after multiplication (e.g., TSM adds +1) */
  readonly flatMPBonus: number;
}
```

## Non-Goals

This specification does NOT cover:

- **Heat-based movement penalties**: Covered by heat-management spec
- **Terrain movement costs**: Covered by terrain-system spec
- **Piloting skill rolls**: Covered by personnel-management spec
- **Damage-based movement reduction**: Covered by damage-system spec
- **UI components**: Covered by customizer-tabs spec
- **Database persistence**: Covered by unit-services spec
