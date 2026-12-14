# spatial-combat-system Specification

## Purpose

Defines the spatial combat mechanics for BattleMech tactical gameplay, including unit positioning, range calculations, and line-of-sight determination. It bridges hex-coordinate math with combat resolution: unit positions with facing and prone status, range and weapon-specific brackets, LOS with terrain elevation and blocking, and per-player visibility helpers.

**Implementation**: `src/utils/gameplay/unitPosition.ts`, `src/utils/gameplay/range.ts`, `src/utils/gameplay/lineOfSight.ts`

## Requirements

### Requirement: Unit Position Creation and Management

Unit positions SHALL hold unitId, coordinate, facing (default `Facing.North` 0) and prone (default false). Updates SHALL be immutable and preserve untouched fields; a move to a new coordinate and facing SHALL clear prone.

#### Scenario: Create unit position with defaults

- **WHEN** a position is created for "mech-1" at (5,3)
- **THEN** it SHALL have unitId "mech-1", coordinate (5,3), facing North (0), prone false

#### Scenario: Create unit position with explicit facing

- **WHEN** "mech-2" is created at (2,4) facing Southeast (2)
- **THEN** facing SHALL be Southeast (2) and prone false

#### Scenario: Create prone unit position

- **WHEN** "mech-3" is created at (1,1) with prone=true
- **THEN** prone SHALL be true and facing North (0)

#### Scenario: Update position coordinate immutably

- **WHEN** a coordinate changes (2,3) → (4,5)
- **THEN** a new position SHALL have (4,5), facing and prone preserved, original unchanged

#### Scenario: Update position facing immutably

- **WHEN** facing changes North → Southeast
- **THEN** a new position SHALL have Southeast (2), coordinate and prone preserved, original unchanged

#### Scenario: Move position to new coordinate and facing

- **WHEN** a position moves from (2,3) North to (3,4) Southeast
- **THEN** the new position SHALL be (3,4), Southeast (2), prone false (standing from the move), original unchanged

### Requirement: Facing Operations

The system SHALL rotate facings (mod 6), give opposites, compute shortest step differences and the rotation direction (1 clockwise, −1 counter-clockwise).

#### Scenario: Rotate facing clockwise by 1 step

- **WHEN** North rotates clockwise 1
- **THEN** it SHALL be Northeast (1)

#### Scenario: Rotate facing clockwise by 3 steps

- **WHEN** North rotates clockwise 3
- **THEN** it SHALL be South (3)

#### Scenario: Rotate facing clockwise wraps around

- **WHEN** Northwest (5) rotates clockwise 2
- **THEN** it SHALL be Northeast (1)

#### Scenario: Rotate facing counter-clockwise by 1 step

- **WHEN** Southeast (2) rotates counter-clockwise 1
- **THEN** it SHALL be Northeast (1)

#### Scenario: Get opposite facing

- **WHEN** the opposite of North is requested
- **THEN** it SHALL be South (3)

#### Scenario: Calculate facing difference

- **WHEN** North → Southeast difference is computed
- **THEN** it SHALL be 2

#### Scenario: Calculate facing difference wraps around

- **WHEN** North → Northwest difference is computed
- **THEN** it SHALL be 1 (shortest path)

#### Scenario: Get rotation direction clockwise

- **WHEN** direction North → Southeast is computed
- **THEN** it SHALL be 1

#### Scenario: Get rotation direction counter-clockwise

- **WHEN** direction North → Northwest is computed
- **THEN** it SHALL be −1

### Requirement: Position Map Operations

Position maps SHALL support immutable add/remove plus get, find-at-coordinate and readonly listing.

#### Scenario: Create empty position map

- **WHEN** a map is created
- **THEN** it SHALL be empty with size 0

#### Scenario: Add unit to position map

- **WHEN** "mech-1" at (5,3) is added to an empty map
- **THEN** a new map SHALL contain it and the original SHALL stay empty

#### Scenario: Get unit position from map

- **WHEN** "mech-1" is looked up
- **THEN** its position at (5,3) SHALL return

#### Scenario: Remove unit from position map

- **WHEN** "mech-1" is removed from a 3-unit map
- **THEN** a new 2-unit map SHALL return and the original SHALL keep 3

#### Scenario: Find unit at coordinate

- **WHEN** a unit at (5,3) is searched for
- **THEN** its position SHALL return, or undefined if none

#### Scenario: Get all positions from map

- **WHEN** all positions of a 3-unit map are requested
- **THEN** a readonly array of 3 SHALL return

### Requirement: Range Calculation

Range brackets SHALL be Short 0-3 (+0), Medium 4-6 (+2), Long 7-15 (+4), Extreme 16+ (+6).

#### Scenario: Calculate range between adjacent hexes

- **WHEN** range (0,0) → (1,0) is computed
- **THEN** distance SHALL be 1, Short, +0

#### Scenario: Calculate range at short bracket boundary

- **WHEN** range (0,0) → (3,0) is computed
- **THEN** distance SHALL be 3, Short, +0

#### Scenario: Calculate range at medium bracket

- **WHEN** range (0,0) → (5,0) is computed
- **THEN** distance SHALL be 5, Medium, +2

#### Scenario: Calculate range at long bracket

- **WHEN** range (0,0) → (10,0) is computed
- **THEN** distance SHALL be 10, Long, +4

#### Scenario: Calculate range at extreme bracket

- **WHEN** range (0,0) → (20,0) is computed
- **THEN** distance SHALL be 20, Extreme, +6

#### Scenario: Range bracket definitions

- **WHEN** brackets are determined
- **THEN** Short SHALL be 0-3 (+0), Medium 4-6 (+2), Long 7-15 (+4), Extreme 16+ (+6)

### Requirement: Weapon Range Calculation

Weapon range SHALL use the weapon's profile (short/medium/long, optional extreme and minimum). Beyond long SHALL be `OutOfRange` with modifier Infinity and `inRange` false. Inside minimum range, `minimumRangePenalty = minimum − distance + 1`, else 0.

#### Scenario: Weapon range profile definition

- **WHEN** a medium laser profile is defined
- **THEN** short SHALL be 3, medium 6, long 9, extreme and minimum undefined

#### Scenario: LRM range profile with minimum range

- **WHEN** an LRM-20 profile is defined
- **THEN** short SHALL be 6, medium 14, long 21, minimum 6

#### Scenario: Weapon in short range

- **WHEN** a medium laser fires at distance 2
- **THEN** it SHALL be Short, +0, inRange true

#### Scenario: Weapon in medium range

- **WHEN** a medium laser fires at distance 5
- **THEN** it SHALL be Medium, +2, inRange true

#### Scenario: Weapon out of range

- **WHEN** a medium laser fires at distance 12
- **THEN** it SHALL be `OutOfRange`, modifier Infinity, inRange false

#### Scenario: Minimum range penalty

- **WHEN** an LRM (minimum 6) fires at distance 3
- **THEN** `minimumRangePenalty` SHALL be 4, Short, inRange true

#### Scenario: No minimum range penalty when beyond minimum

- **WHEN** an LRM fires at distance 8
- **THEN** `minimumRangePenalty` SHALL be 0 and the bracket Medium

### Requirement: Line of Sight Calculation

LOS SHALL be computed over intervening hexes with terrain blocking and elevation: adjacent hexes always have LOS; heavy woods and buildings can block; light woods does not. Results SHALL include `hasLOS`, `interveningHexes`, `blockedBy` and `blockingTerrain`.

#### Scenario: Adjacent hexes always have LOS

- **WHEN** LOS (0,0) → (1,0) is computed
- **THEN** `hasLOS` SHALL be true, `interveningHexes` empty, `blockedBy` undefined

#### Scenario: Clear LOS with no intervening terrain

- **WHEN** LOS (0,0) → (5,0) crosses clear terrain
- **THEN** `hasLOS` SHALL be true with 4 intervening hexes and no `blockedBy`

#### Scenario: LOS blocked by heavy woods

- **WHEN** heavy woods sits at (2,0)
- **THEN** `hasLOS` SHALL be false, `blockedBy` (2,0), `blockingTerrain` `TerrainType.HeavyWoods`

#### Scenario: LOS blocked by building

- **WHEN** a 2-level building sits at (3,0)
- **THEN** `hasLOS` SHALL be false, `blockedBy` (3,0), `blockingTerrain` `TerrainType.Building`

#### Scenario: Light woods does not block LOS

- **WHEN** light woods sits at (2,0)
- **THEN** `hasLOS` SHALL be true with 4 intervening hexes and no `blockedBy`

#### Scenario: Elevation allows seeing over terrain

- **WHEN** a shooter at elevation 3 targets (5,0) at elevation 0 past 1-level woods at (2,0) elevation 0
- **THEN** `hasLOS` SHALL be true (shooter height 4 over woods height 1)

#### Scenario: Terrain blocks LOS at same elevation

- **WHEN** both ends are at elevation 0 with a 2-level building at (2,0)
- **THEN** `hasLOS` SHALL be false (LOS height 1 < building 2) with `blockedBy` (2,0)

### Requirement: Terrain Feature Parsing

Terrain strings SHALL parse to feature arrays: a simple type name gives one level-1 feature, JSON arrays parse directly, and empty or unknown strings give `[]` (clear).

#### Scenario: Parse simple terrain type

- **WHEN** "light_woods" is parsed
- **THEN** one feature `TerrainType.LightWoods` level 1 SHALL return

#### Scenario: Parse empty terrain string

- **WHEN** "" is parsed
- **THEN** `[]` SHALL return

#### Scenario: Parse JSON terrain features

- **WHEN** `'[{"type":"building","level":2}]'` is parsed
- **THEN** one feature `TerrainType.Building` level 2 SHALL return

#### Scenario: Parse unknown terrain defaults to clear

- **WHEN** "unknown_type" is parsed
- **THEN** `[]` SHALL return

### Requirement: Position Queries

The system SHALL answer prone, same-hex, facing name and abbreviation queries.

#### Scenario: Check if unit is prone

- **WHEN** a prone=true position is checked
- **THEN** it SHALL be true

#### Scenario: Check if two positions are in same hex

- **WHEN** (2,3) and (2,3) are compared
- **THEN** the result SHALL be true

#### Scenario: Check if two positions are in different hexes

- **WHEN** (2,3) and (3,2) are compared
- **THEN** the result SHALL be false

#### Scenario: Get facing name

- **WHEN** the name of North (0) is requested
- **THEN** it SHALL be "North"

#### Scenario: Get facing abbreviation

- **WHEN** the abbreviation of Northeast (1) is requested
- **THEN** it SHALL be "NE"

### Requirement: Range Helper Functions

The system SHALL provide adjacency, exact-range (ring) and within-range helpers.

#### Scenario: Check if positions are adjacent

- **WHEN** (0,0) and (1,0) are checked
- **THEN** they SHALL be adjacent

#### Scenario: Check if positions are not adjacent

- **WHEN** (0,0) and (3,0) are checked
- **THEN** they SHALL NOT be adjacent

#### Scenario: Get coordinates at exact range

- **WHEN** coordinates at range 2 from (0,0) are requested
- **THEN** 12 hexes, all at distance 2, SHALL return

#### Scenario: Get coordinates within range

- **WHEN** coordinates within range 2 from (0,0) are requested
- **THEN** 19 hexes at distance 0-2 SHALL return

### Requirement: LOS Height Interpolation

LOS height SHALL interpolate linearly between shooter and target; terrain taller than the interpolated height at its hex SHALL block, shorter SHALL NOT.

#### Scenario: LOS height at midpoint

- **WHEN** height is interpolated from 0 to 4 at distance 2 of 4
- **THEN** it SHALL be 2

#### Scenario: LOS height at quarter point

- **WHEN** at distance 1 of 4
- **THEN** it SHALL be 1

#### Scenario: LOS height at three-quarter point

- **WHEN** at distance 3 of 4
- **THEN** it SHALL be 3

#### Scenario: Terrain blocks if taller than interpolated LOS height

- **WHEN** LOS height is 2 and terrain is 3
- **THEN** LOS SHALL be blocked

#### Scenario: Terrain does not block if shorter than interpolated LOS height

- **WHEN** LOS height is 3 and terrain is 2
- **THEN** LOS SHALL NOT be blocked

### Requirement: Per-Player Visibility Helper

The module SHALL export `canPlayerSeeUnit(playerId: string, unitId: string, state: IGameState): boolean` and `visibleUnitsForPlayer(playerId: string, state: IGameState): string[]`, so the fog filter runs in O(own-units) per query. Own units SHALL be visible without any LOS computation; an enemy is visible if any owned unit has clear LOS within sensor range.

#### Scenario: Helper signature

- **WHEN** the public API is inspected
- **THEN** it SHALL export `canPlayerSeeUnit(playerId, unitId, state): boolean` and `visibleUnitsForPlayer(playerId, state): string[]`

#### Scenario: Returns true for own units

- **WHEN** `canPlayerSeeUnit('pid_a', U.id, state)` is called for a `pid_a` unit
- **THEN** it SHALL return `true` with no LOS computation

#### Scenario: Returns true when any owned unit has LOS

- **WHEN** exactly one of three `pid_a` units has clear LOS to enemy `E`
- **THEN** `canPlayerSeeUnit('pid_a', E.id, state)` SHALL be `true`

#### Scenario: Returns false when no owned unit can see

- **WHEN** every `pid_a` unit's LOS to `E` is blocked or `E` is beyond every sensor range
- **THEN** it SHALL be `false`

### Requirement: Visible Units Aggregate Helper

`visibleUnitsForPlayer` SHALL list every unit the player can currently see (own plus seen enemies), unique and lexicographically sorted for deterministic cache hashing.

#### Scenario: Aggregate includes own units

- **WHEN** it is called for a player with 3 units
- **THEN** all 3 own ids SHALL be included

#### Scenario: Aggregate includes seen enemies

- **WHEN** that player can also see 2 enemies
- **THEN** exactly 5 ids SHALL return

#### Scenario: Aggregate sorted and unique

- **WHEN** it returns
- **THEN** ids SHALL be unique and lexicographically sorted

## Cross-References

### Dependencies

- **hex-coordinate-system**: hex distance, line drawing, coordinate operations
- **firing-arc-calculation**: firing arcs for target selection
- **terrain-system**: terrain types, properties, LOS blocking rules

### Used By

- **combat-resolution**: range modifiers, LOS validation for attacks
- **movement-system**: position updates after movement
- **tactical-map-interface**: display of unit positions and ranges
- **target-selection**: valid targets by range and LOS
