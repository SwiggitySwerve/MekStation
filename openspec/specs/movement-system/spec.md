# movement-system Specification

## Purpose

Movement rules for construction and play: walk/run/jump MP, movement enhancements, heat effects on MP and movement heat, terrain/elevation/posture legality, aerospace 2D flight, movement events and step chains, projection/commit agreement and per-turn movement reset. Construction sources: `src/hooks/useMovementCalculations.ts` and `src/utils/construction/movementCalculations.ts`. The construction hook's jump-jet types are `Standard`, `Improved` and `Mechanical Jump Boosters`, and its enhancements are `masc`, `tsm` and `supercharger`.

## Requirements

### Requirement: Walk/Run MP Calculation

Movement points SHALL be calculated from engine rating and tonnage: `walkMP = floor(engineRating / tonnage)` (minimum 1) and `runMP = ceil(walkMP × 1.5)`.

#### Scenario: Walk MP

- **THEN** walkMP SHALL be floor(engineRating / tonnage), minimum 1

#### Scenario: Run MP

- **THEN** runMP SHALL be ceil(walkMP × 1.5)

### Requirement: Jump Jets

The system SHALL support 8 jump jet types.

#### Scenario: Standard jump jets

- **THEN** standard jump MP SHALL equal the number of jump jets, SHALL NOT exceed walk MP, and jet weight SHALL vary by tonnage class

### Requirement: Movement Enhancements

The system SHALL support MASC, TSM, Supercharger, and Partial Wing with accurate variable calculations using the `EquipmentCalculatorService`. Context SHALL supply `mechTonnage`, `engineRating`, `engineWeight` and `directFireWeaponTonnage`.

#### Scenario: MASC weight calculation (IS)

- **THEN** IS MASC weight SHALL be round(tonnage / 20) (85t → 4, 90t → 5), slots = weight, cost = tonnage × 1000 C-Bills, via `EquipmentCalculatorService.calculateProperties('masc-is', context)`

#### Scenario: MASC weight calculation (Clan)

- **THEN** Clan MASC weight SHALL be round(tonnage / 25), slots = weight, cost = tonnage × 1000 C-Bills, via `EquipmentCalculatorService.calculateProperties('masc-clan', context)`

#### Scenario: Supercharger weight calculation

- **THEN** Supercharger weight SHALL be ceil(engineWeight / 10) rounded to 0.5 t, 1 fixed slot, cost = engineWeight × 10000 C-Bills, via `EquipmentCalculatorService.calculateProperties('supercharger', context)`

#### Scenario: Supercharger placement restrictions

- **THEN** a Supercharger MUST be in a torso location adjacent to the engine

#### Scenario: Partial Wing weight calculation

- **THEN** Partial Wing weight SHALL be mechTonnage × 0.05 rounded to 0.5 t, 3 slots per side torso (6 total), cost = weight × 50000 C-Bills

#### Scenario: TSM cost calculation

- **THEN** TSM cost SHALL be mechTonnage × 16000 C-Bills, weight 0 (replaces standard myomer), 6 slots across torso/legs

#### Scenario: Enhancement recalculation on engine change

- **WHEN** engine rating or type changes with MASC or Supercharger equipped
- **THEN** their weight and slots SHALL be recalculated and the equipment instances updated

### Requirement: Variable Equipment Context

The system SHALL provide calculation context for variable equipment.

#### Scenario: Context availability

- **THEN** the context SHALL provide mechTonnage, engineRating, engineWeight and directFireWeaponTonnage

### Requirement: Heat MP Reduction

Heat SHALL reduce available walking movement points using the formula `floor(heat / 5)`. Available running and sprinting MP SHALL be re-derived from the heat-adjusted walk MP (`run = ceil(adjustedWalk * 1.5)`; `sprint = adjustedWalk * 2` without active MP boosters), never by subtracting the penalty from the pre-derived run or sprint values. Jump MP SHALL NOT be reduced by heat. Walk MP SHALL NOT drop below 0.

#### Scenario: Heat 9 reduces MP by 1

- **THEN** heat 9 SHALL reduce walk by `floor(9 / 5) = 1`, with run re-derived

#### Scenario: Heat 15 reduces MP by 3

- **THEN** heat 15 SHALL reduce walk by `floor(15 / 5) = 3`, with run re-derived

#### Scenario: Heat does not reduce MP below 0

- **THEN** walk 2 at heat 15 SHALL give walk 0, and the unit cannot walk or run

#### Scenario: Run MP derives from heat-adjusted walk, not raw subtraction

- **THEN** walk 5 / run 8 at heat 10 SHALL give walk 3 and run `ceil(3 * 1.5) = 5` (not `8 - 2 = 6`)

#### Scenario: Jump MP is heat-immune

- **THEN** jump 4 at heat 15 SHALL stay 4

### Requirement: Movement Generates Heat

Movement SHALL add heat per [Per-Turn Heat Generation](../heat-management-system/spec.md#requirement-per-turn-heat-generation). Standard jump heat uses hexes jumped, with a minimum of 3.

#### Scenario: Walking adds 1 heat

- **THEN** walking any distance SHALL add +1

#### Scenario: Running adds 2 heat

- **THEN** running SHALL add +2

#### Scenario: Standard jump heat uses hexes jumped

- **THEN** jumping 5 hexes with 7 jump MP available SHALL add +5

#### Scenario: Minimum jump heat of 3

- **THEN** jumping 2 hexes SHALL add +3

#### Scenario: Stationary unit generates no movement heat

- **THEN** a unit that did not move SHALL add no movement heat

### Requirement: Heat Reduces Effective Movement

Effective walk MP SHALL be reduced by `floor(heat / 5)` each turn the unit has heat. Effective run and sprint MP SHALL be re-derived from the heat-adjusted walk MP (`run = ceil(adjustedWalk * 1.5)`; `sprint = adjustedWalk * 2` without active MP boosters). Effective jump MP SHALL NOT be reduced by heat.

#### Scenario: Heat 9 reduces effective MP by 1

- **THEN** walk 5 / run 8 at heat 9 SHALL give walk 4 and run `ceil(4 * 1.5) = 6`

#### Scenario: Heat 15 reduces effective MP by 3

- **THEN** walk 5 at heat 15 SHALL give walk 2

#### Scenario: TSM interaction

- **THEN** walk 5 with active TSM at heat 9 SHALL give walk 6 (5 + 2 TSM - 1 heat)

#### Scenario: Run derives from heat-adjusted walk at heat 10

- **THEN** walk 5 / run 8 at heat 10 SHALL give walk 3 and run `ceil(3 * 1.5) = 5` (not `8 - 2 = 6`)

#### Scenario: Jump MP unaffected by heat

- **THEN** jump 5 at heat 10 SHALL stay 5

### Requirement: Terrain PSR Triggers

The movement system SHALL trigger a PSR when a unit enters rubble, runs into rough terrain, or enters or exits water of depth 1+.

#### Scenario: Entering rubble triggers PSR

- **THEN** entering rubble SHALL trigger a PSR

#### Scenario: Running through rough terrain triggers PSR

- **THEN** running into rough terrain SHALL trigger a PSR

#### Scenario: Entering water triggers PSR

- **THEN** entering depth 1+ water SHALL trigger a PSR

#### Scenario: Exiting water triggers PSR

- **THEN** exiting depth 1+ water SHALL trigger a PSR

### Requirement: Prone/Standing-Up Movement Costs

Standing up from prone SHALL cost the represented stand-up MP and require a successful PSR unless represented unit rules make the stand-up automatic or impossible.

#### Scenario: Playtest3 three-hit heavy-duty gyro stand-up remains rollable

- **GIVEN** `playtest_3` and a prone Mek with a heavy-duty gyro at three hits
- **WHEN** projection or committed movement evaluates a ground stand-up
- **THEN** a legal, in-budget destination SHALL stay reachable, the projection SHALL show a finite stand-up PSR target including the heavy-duty gyro damage modifier, and commit SHALL roll that same PSR rather than treat the gyro as destroyed

#### Scenario: Playtest3 four-hit heavy-duty gyro stand-up is impossible

- **GIVEN** `playtest_3` and a prone Mek with a heavy-duty gyro at four hits
- **THEN** the destination SHALL be unreachable before commit with `Cannot stand with a destroyed gyro`
- **AND** committed movement SHALL keep the unit prone at its origin without emitting `UnitStood`

### Requirement: Shutdown Prevents Movement

A shutdown unit SHALL be unable to move during the movement phase.

#### Scenario: Shutdown unit cannot move

- **THEN** a shutdown unit SHALL NOT move and SHALL skip the movement phase

#### Scenario: Shutdown unit remains in place

- **THEN** it SHALL stay in its hex with movement type "Stationary"

### Requirement: Movement Calculations Hook

The system SHALL provide `useMovementCalculations` (`src/hooks/useMovementCalculations.ts:131-193`) to derive movement statistics from unit configuration. Walk MP range is `[ceil(10 / tonnage), floor(400 / tonnage)]`; standard jets cap jump MP at walk MP, while improved jets cap it at run MP.

#### Scenario: Compute Walk/Run MP from engine rating and tonnage

- **THEN** tonnage 50 / rating 200 SHALL give walkMP 4 and runMP 6

#### Scenario: Compute valid Walk MP range from tonnage

- **THEN** tonnage 50 SHALL give walkMPRange {min: 1, max: 8}

#### Scenario: Compute max Jump MP for standard jump jets

- **THEN** walkMP 4 with STANDARD jets SHALL give maxJumpMP 4

#### Scenario: Compute max Jump MP for improved jump jets

- **THEN** walkMP 4 with IMPROVED jets SHALL give maxJumpMP 6 (ceil(4 × 1.5))

#### Scenario: Compute enhanced max Run MP with MASC

- **THEN** walkMP 4 with MASC SHALL give maxRunMP 8 (floor(4 × 2.0))

#### Scenario: Compute enhanced max Run MP with TSM

- **THEN** walkMP 4 with TSM SHALL give maxRunMP 7 (floor(4 × 1.5) + 1)

#### Scenario: No enhanced max Run MP without enhancement

- **THEN** enhancement null SHALL give maxRunMP undefined

#### Scenario: Detect max engine rating

- **THEN** rating 400 SHALL set isAtMaxEngineRating true

#### Scenario: Clamp Walk MP to valid range

- **THEN** tonnage 50 with clampWalkMP(10) SHALL return 8

#### Scenario: Clamp Jump MP to max allowed

- **THEN** walkMP 4, STANDARD jets, clampJumpMP(6) SHALL return 4

#### Scenario: Calculate engine rating for desired Walk MP

- **THEN** tonnage 50 with getEngineRatingForWalkMP(5) SHALL return 250

### Requirement: Engine Rating Constraints

Engine rating SHALL be constrained to the range 10-400 per BattleTech TechManual (`MIN_ENGINE_RATING`/`MAX_ENGINE_RATING`, `src/hooks/useMovementCalculations.ts:26-29`).

#### Scenario: Minimum engine rating

- **THEN** the minimum engine rating SHALL be 10

#### Scenario: Maximum engine rating

- **THEN** the maximum engine rating SHALL be 400

#### Scenario: Walk MP range for 100-ton unit

- **THEN** tonnage 100 SHALL give walkMPRange {min: 1, max: 4}

### Requirement: Movement Enhancement Effects

The system SHALL compute enhanced max run MP as `floor(walkMP × (1.5 + runMultiplierBonus)) + flatMPBonus` (`src/utils/construction/movementCalculations.ts:42-82`). MASC and Supercharger add `runMultiplierBonus` 0.5; TSM adds `flatMPBonus` 1.

#### Scenario: MASC enhancement

- **THEN** walkMP 4 with MASC SHALL give bonus 0.5 and maxRunMP 8

#### Scenario: Supercharger enhancement

- **THEN** walkMP 4 with Supercharger SHALL give bonus 0.5 and maxRunMP 8

#### Scenario: TSM enhancement

- **THEN** walkMP 4 with TSM SHALL give flatMPBonus 1 and maxRunMP 7

#### Scenario: Multiple enhancements (MASC + TSM)

- **THEN** walkMP 4 with MASC and TSM SHALL give maxRunMP floor(4 × 2.0) + 1 = 9

### Requirement: Hook Memoization

The hook SHALL memoize all computed values to prevent unnecessary recalculations (`src/hooks/useMovementCalculations.ts:137-180`).

#### Scenario: Memoize walkMP

- **THEN** walkMP SHALL depend only on [engineRating, tonnage]

#### Scenario: Memoize runMP

- **THEN** runMP SHALL depend only on [walkMP]

#### Scenario: Memoize maxRunMP

- **THEN** maxRunMP SHALL depend only on [enhancement, walkMP]

#### Scenario: Memoize helper functions

- **THEN** getEngineRatingForWalkMP, clampWalkMP and clampJumpMP SHALL be stable references for the same tonnage

### Requirement: Aerospace 2D Simplified Movement

Aerospace movement SHALL use a 2D-simplified flight model: a path on the hex map of up to `2 × safeThrust` hexes with no altitude change (`src/utils/gameplay/aerospace/movement.ts`). No scenario flag selects a different flight model. Altitude is not part of this movement rule; the unit's altitude band is kept in its combat state and read by combat rules such as the ground-to-air altitude modifier (`src/utils/gameplay/aerospace/groundToAir.ts`).

#### Scenario: 2D-simplified mode — legacy flying unit range

- **THEN** an ASF with safeThrust 6 SHALL move up to `2 × safeThrust = 12 hexes` in a straight line plus at most one ≤ 60° turn

#### Scenario: 2D-simplified mode — reaching board edge exits unit

- **WHEN** a flying unit's path reaches a board-edge hex
- **THEN** `AerospaceExited` SHALL fire and the unit SHALL go off-map for the scenario return delay (default 2 turns)

#### Scenario: 2D-simplified mode — re-entry from off-map

- **WHEN** the return delay has elapsed and the owner picks a board-edge hex
- **THEN** `AerospaceEntered` SHALL fire and the unit SHALL resume with its exit facing

### Requirement: Fuel Consumption per Turn

Flying units SHALL consume fuel equal to the thrust used each turn.

#### Scenario: Fuel burn

- **WHEN** end-of-turn cleanup runs
- **THEN** fuel SHALL drop by the thrust used; at 0 `FuelDepleted` SHALL fire and the unit SHALL leave the board next movement phase without re-entry this scenario

### Requirement: Fly-Over Strafe Movement

The system SHALL allow a flying unit to declare a strafe path during movement, applying attacks to ground units in the path hexes. Each strafed shot SHALL add a flat +2 to-hit penalty (`STRAFE_PER_HEX_TO_HIT_PENALTY` in `src/utils/gameplay/aerospace/flyOver.ts`). Until the two rules are reconciled, this flat +2 takes precedence for strafe: the altitude-tier modifier in `aerospace-deployment` → Air-to-Ground Combat is not applied to strafed shots.

#### Scenario: 2D-simplified strafe — base +2 only

- **GIVEN** an ASF strafing 4 hexes, 2 with enemy ground units
- **THEN** Nose or Wing weapons SHALL fire at those units during movement, each shot at +2, and `AerospaceFlyOver` SHALL record affected hexes and damage

### Requirement: Planned Movement UI Projection

The movement system SHALL expose a `plannedMovement` projection shape on the gameplay store that represents the player's in-progress (uncommitted) movement plan for a selected unit, so UI surfaces can render path previews and facing pickers without mutating session state.

#### Scenario: Planned movement records destination, path, and facing

- **WHEN** the player commits a reachable hex as destination for a selected Player unit in Movement
- **THEN** `plannedMovement` SHALL hold `unitId`, `destination`, `path`, `mpType` and `facing`, with `facing` defaulting to the last segment's travel direction

#### Scenario: Planned movement cleared on phase exit

- **THEN** entering Weapon Attack SHALL set `plannedMovement` to `null`

#### Scenario: Planned movement cleared on deselection

- **THEN** selecting another unit SHALL clear the plan; the store holds at most one `plannedMovement`

### Requirement: Reachable Hex Derivation by MP Type

The movement system SHALL provide a `deriveReachableHexes(unit, mpType)` function that returns every hex reachable with the given movement type (Walk, Run, Jump), including the MP cost to each hex, using the existing A* pathfinder.

#### Scenario: Imported unit height feeds bridge clearance

- **GIVEN** a unit with an imported or source-derived entity height (supported Mek, VTOL, tank, small craft, dropship or conventional infantry mount class; LAM/QuadVee conversion mode and infantry mount height, beast-size or MegaMek mount identity can change it; runtime state may override the height, switch mode or mount/dismount)
- **WHEN** naval, hydrofoil or submarine bridge-clearance movement is projected across water and bridge terrain
- **THEN** projection SHALL use the runtime-resolved height, falling back to the imported height
- **AND** committed validation SHALL give the same bridge-clearance result for the same path

### Requirement: Movement Commit Event Emission

The movement system SHALL, on player-confirmed movement commit, append a `MovementLocked` event to the session event stream whose payload contains the committed path, final facing, and declared MP type.

#### Scenario: Commit path emits MovementLocked event

- **WHEN** the player clicks "Commit Move" on a valid plan
- **THEN** `MovementLocked` `{unitId, path, facing, mpType}` SHALL be appended and the unit SHALL move to the terminal hex with the planned facing

#### Scenario: Commit with invalid destination rejected

- **GIVEN** an intervening event made the destination unreachable
- **THEN** the commit SHALL be rejected with no `MovementLocked` and the toast `"Destination no longer reachable"`

### Requirement: Movement Animation Replay Backfill

The movement event consumers (animation layer, replay) SHALL handle legacy event streams that lack full path data without crashing, so older sessions remain replayable after the path-bearing event contract (`MovementLocked` / `MovementCommitted`) lands.

#### Scenario: Backfill for legacy events

- **GIVEN** legacy events storing only the destination
- **THEN** animation SHALL snap instantly without crashing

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

- **GIVEN** a 5-MP walk: forward 2, turn right, forward 2, turn right, forward 1
- **THEN** `payload.steps` SHALL be forward(0), forward(1), turn(2), forward(3), forward(4), turn(5), forward(6), and the `step.mpCost` sum SHALL equal `payload.mpUsed`

#### Scenario: A jump move emits a single jump step (not a chain of forward steps)

- **GIVEN** a 4-MP jump from `(q=0, r=0)` to `(q=4, r=0)`
- **THEN** `payload.steps` SHALL hold exactly one `kind: 'jump'` entry with the move's `from`/`to` and `mpCost` equal to `payload.mpUsed`, and `payload.movementType` SHALL be `'jump'`

#### Scenario: A charge declaration produces a chargeDeclared step at the end of the chain

- **GIVEN** a charge on opponent-1 after a 3-hex straight forward move
- **THEN** the last step SHALL be `kind: 'chargeDeclared'` with `targetId` `'opponent-1'` and `straightLineHexes` `3`

#### Scenario: A stand-up step records its MP cost and PSR trigger

- **GIVEN** a prone unit attempting to stand
- **THEN** `payload.steps` SHALL begin with `kind: 'standUp'`, `mpCost` 2 (Total Warfare Errata) and `psrTriggered` `true` (the AttemptStand PSR fires regardless of outcome)

### Requirement: Movement Decomposition Fields

Every `movement_declared` event SHALL include four optional decomposition fields summarizing the chain:

- `hexesMoved: number` — total hex transitions (`path.length - 1`); equals the count of forward + lateral + jump steps that result in a hex-position change.
- `straightHexes: number` — number of hexes entered without a facing change in the same step (forward + backward + lateral, excluding turns and stand-up / go-prone steps).
- `turningMpCost: number` — `mpUsed - straightHexes - jumpMpCost - specialStepMpCost`; the residual MP that went to facing changes only.
- `netDisplacement: number` — `hexDistance(from, to)` computed via the existing axial-distance utility; equals the straight-line distance from start to end regardless of path.

These fields SHALL be derived deterministically from the `steps` array when both are present. When `steps` is omitted (legacy stream), consumers MAY treat the four fields as the only available decomposition.

#### Scenario: Decomposition fields satisfy the conservation invariant

- **GIVEN** `mpUsed: 5`, `straightHexes: 4`, `turningMpCost: 1`, no jump steps
- **THEN** `straightHexes + turningMpCost` SHALL equal `mpUsed`, and `straightHexes` SHALL equal the count of `kind: 'forward' | 'backward' | 'lateral'` steps

#### Scenario: Net displacement equals hexDistance regardless of path

- **GIVEN** a move from `(q=0, r=0)` to `(q=3, r=0)` over 5 hex transitions
- **THEN** `payload.hexesMoved` SHALL be 5 and `payload.netDisplacement` 3 (= `hexDistance({q:0,r:0}, {q:3,r:0})`)

### Requirement: Hex Coordinate Board Label Utility

The hex-math utility module (`src/utils/gameplay/hexMath.ts`) SHALL export a function `coordToBoardLabel(coord: IHexCoordinate): string` that converts an axial `(q, r)` coordinate to a MegaMek-standard 4-digit `NNNN` board-label string where the first two digits are the 1-indexed column and the last two digits are the 1-indexed row, both using `String.prototype.padStart(2, '0')` for zero-padding.

The function SHALL be the inverse of the existing `convertOffsetToAxial(col, row)` in `src/lib/parsers/megaMekBoard.ts:141` so that round-tripping is identity over the valid coordinate range.

#### Scenario: Axial origin maps to 4-digit `0101`

- **THEN** `{q: 0, r: 0}` SHALL map to `'0101'`

#### Scenario: A typical board hex round-trips through axial and back

- **THEN** `coordToBoardLabel(convertOffsetToAxial(12, 7))` SHALL return `'1207'`

### Requirement: Destroyed Gyro Nontracked Movement Projection

Movement projection and movement commit validation SHALL reject represented non-prone destroyed-gyro movement when the active movement mode is not tracked or wheeled.

#### Scenario: Standing destroyed-gyro Mek cannot use ordinary movement

- **GIVEN** a non-prone unit with a destroyed gyro using walk, run, jump or another non-tracked/non-wheeled mode
- **THEN** preview and commit SHALL reject the destination, explaining that destroyed-gyro movement only permits tracked or wheeled movement

#### Scenario: Tracked and wheeled destroyed-gyro movement remains legal

- **GIVEN** the same unit with tracked or wheeled movement
- **THEN** destinations SHALL stay reachable when terrain and MP allow, and commit SHALL match the preview's MP and path

### Requirement: Movement Declaration Captures Go-Prone Posture Attempts

The movement event model SHALL capture same-hex hull-down `GO_PRONE` posture attempts as replay-safe movement declarations.

#### Scenario: Go-prone declaration carries posture metadata

- **GIVEN** a hull-down Mek-style unit commits go-prone
- **THEN** `MovementDeclared` SHALL include `goProneAttempt: true` and a `goProne` step at the current hex with `mpCost: 0`, with zero displacement and zero movement heat

### Requirement: Movement Declaration Captures Hull-Down Entry Attempts

The movement event model SHALL capture same-hex standing `HULL_DOWN` posture attempts as replay-safe movement declarations.

#### Scenario: Hull-down entry declaration carries posture metadata

- **GIVEN** a standing Mek-style unit commits hull-down
- **THEN** `MovementDeclared` SHALL include `hullDownEntryAttempt: true` and a `hullDown` step at the current hex with the entry MP cost, with zero displacement and walking heat

### Requirement: Prone Hull-Down Entry Uses Source-Backed Location Costs

Movement declaration SHALL price a prone Mek-style unit's `HULL_DOWN` posture entry from represented per-location leg/support damage.

#### Scenario: Prone hull-down entry pays actuator and hip costs

- **GIVEN** a prone Mek-style unit with actuator crits on support locations commits hull-down
- **THEN** the declaration SHALL stay in place, include `hullDownEntryAttempt: true`, and cost 1 MP + 1 per non-hip leg actuator crit + 1 per hip crit
- **AND** replay SHALL clear prone and set hull-down without a stand-up PSR

#### Scenario: Destroyed support location blocks prone hull-down entry

- **GIVEN** a destroyed required support location
- **THEN** no declaration SHALL be emitted and invalid metadata SHALL report a 99 MP impossible-cost support-location blocker

### Requirement: Automatic WiGE Landing

Represented positive-altitude WiGE movement SHALL apply MegaMek's automatic landing rule when a WiGE vehicle, Glider ProtoMek, or LAM AirMek moves below its source-backed minimum airborne distance.

#### Scenario: Prior movement distance contributes to automatic WiGE landing

- **GIVEN** a positive-altitude WiGE unit that already moved this turn previews or commits another segment
- **THEN** the minimum-distance check SHALL count hexes already moved plus the projected path; reaching the minimum keeps it airborne, while falling short SHALL give the same landing projection and runtime patch as a one-segment short move

#### Scenario: Hover-style represented movement stays airborne

- **GIVEN** a hover-style movement segment
- **THEN** no landing SHALL be required and no landing state patch appended

### Requirement: Movement Terrain And Elevation Costs

Movement cost calculation SHALL apply source-backed terrain and elevation MP costs for represented unit movement modes while preserving preview and commit validation agreement.

#### Scenario: Directional cliff metadata distinguishes sheer cliffs from hills

- **WHEN** a unit crosses an edge not listed in a hex's cliff-top exit metadata
- **THEN** ordinary elevation rules SHALL apply; sheer-cliff behavior SHALL NOT be inferred from elevation delta alone

#### Scenario: WiGE pays the sheer-cliff ascent surcharge

- **WHEN** a WiGE mover climbs into a hex whose cliff-top metadata exits toward the source
- **THEN** cost SHALL include the +1 MP sheer-cliff surcharge, identically in preview/pathfinding and commit

#### Scenario: Vehicles cannot ascend an encoded sheer cliff without road cover

- **WHEN** a tracked, wheeled or hover vehicle climbs such a cliff and the destination lacks a pavement, paved-road or bridge surface
- **THEN** the move SHALL be blocked with a terrain-blocked reason before commit

### Requirement: Integrated Movement Projection Agreement

Movement projection SHALL represent the same destination legality, MP cost, terrain cost, elevation cost, heat impact, stand-up state, and blocked reason that committed movement validation and resolution will enforce for represented unit movement modes. Turning and facing-change MP SHALL be priced identically by the projection and by committed movement validation for the same path, and jump candidate selection SHALL agree with engine jump legality. Agreement SHALL be enforced by an executable parametrized agreement suite, and any `validatorDisagreement` diagnostic raised by committed movement validation SHALL be a test-failing condition for represented movement modes.

#### Scenario: Represented movement modes stay preview/commit aligned

- **GIVEN** walk, run, jump, vehicle-style, VTOL, WiGE, naval, hover, tracked, UMU, infantry, prone or stand-up movement
- **THEN** a committed path to an unchanged destination SHALL spend the projected MP and heat or reject with the same reason, and terrain/elevation contributors SHALL be inspectable before commit

#### Scenario: Turning MP priced identically by projection and commit validation

- **GIVEN** a bent path charged path-alignment or terminal facing-change MP
- **THEN** the projection SHALL include the same turning charges from the shared turning-cost function, and destinations unaffordable after turning SHALL be projected unreachable

#### Scenario: Jump candidate gate agrees with engine jump legality

- **THEN** every projected jump-reachable hex SHALL pass committed jump validation (elevation, clearance, occupancy/stacking, posture, availability) and every rejected hex SHALL NOT be projected reachable
- **AND** distance pre-filters SHALL only exclude hexes validation also rejects, and prohibited landing-terrain support SHALL be listed as not represented until validation implements it

#### Scenario: Validator disagreement is a failing condition in the agreement suite

- **WHEN** committed validation emits `validatorDisagreement` for a projected destination in the suite
- **THEN** the suite SHALL fail, while production commit stays projection-authoritative with no player-facing hard failure

#### Scenario: Unsupported agreement modes are enumerated, not skipped

- **THEN** modes without fixtures or runtime support SHALL be in an asserted unsupported-agreement-mode list, and removing support for a covered mode SHALL fail the suite

### Requirement: Movement Declaration Runtime State Agreement

Committed positive-altitude WiGE-style movement SHALL replay the automatic landing state transition when MegaMek's short-distance landing rule applies, so post-movement map projection, combat modifiers, and replay state all observe the landed unit state.

#### Scenario: Short WiGE movement commits automatic landing

- **GIVEN** a positive-altitude WiGE-style unit commits a non-jump path shorter than the minimum airborne distance without altitude-control/takeoff steps
- **THEN** the engine SHALL append a replayable runtime state change clearing its WiGE altitude, and later projection SHALL treat it as landed

#### Scenario: Glider ProtoMek uses four-hex minimum distance

- **THEN** a positive-altitude Glider ProtoMek moving four or more hexes without jumping or takeoff steps SHALL NOT emit the landing state

### Requirement: Shared Per-Turn Movement Reset

The reducer and simulation runner SHALL use one movement-owned `resetPerTurnMovementState` function. At a new turn it SHALL reset movement type to Stationary, hexes moved to zero, backward movement, mechanical jump booster use, evade state, evasion bonus, and sprint state. It SHALL remove pending conversion and altitude-control step counts and MP costs. Optional inactive flags MAY remain absent. It SHALL preserve position, posture, equipment, and accumulated heat.

#### Scenario: Prior movement does not affect a skipped next turn

- **GIVEN** a unit ran, jumped, sprinted or evaded in turn one and skips movement in turn two
- **THEN** turn two SHALL have no movement heat, no movement/evasion/sprint to-hit modifiers, and no pending conversion or altitude costs

### Requirement: Booster Counters Advance Once Per Turn

At a new turn the shared reset SHALL advance each previously active MASC and supercharger prior-use counter by one, up to the represented maximum of six, and clear its active flag. An idle booster SHALL decay by two on the first turn after escalation and by one subsequently, never below zero. The reducer SHALL advance counters once for a genuine turn boundary; same-turn Movement entry and repeated turn-start events SHALL NOT advance them. The runner SHALL advance them once per `resetTurnState` invocation.

#### Scenario: Used boosters escalate and then recover independently

- **THEN** only boosters active last turn SHALL escalate, all active flags SHALL clear, and after an idle turn escalated counters SHALL decay by two

#### Scenario: Both event forms cannot double-advance a counter

- **GIVEN** TurnStarted for turn two already applied
- **WHEN** a repeated TurnStarted or PhaseChanged into Initiative arrives, then Movement is entered
- **THEN** neither counter SHALL advance again
