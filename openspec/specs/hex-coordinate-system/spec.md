# hex-coordinate-system Specification

## Purpose

Defines the hexagonal coordinate system used for tactical gameplay, including coordinate representations, distance calculations, line-of-sight algorithms, neighbor enumeration, and grid management operations. This system provides the mathematical foundation for all hex-based tactical operations in MekStation.

## Requirements

### Requirement: Axial Coordinate System

Hex positions SHALL use axial `{ q: number, r: number }` (q column, r row, (0,0) the center hex), keyed as "q,r".

#### Scenario: Axial coordinate representation

- **WHEN** a hex position is represented
- **THEN** it SHALL be `{ q, r }` with q the column offset, r the row offset, and (0,0) the center

#### Scenario: Coordinate key generation

- **WHEN** coordinates become map keys
- **THEN** (3,2) SHALL give "3,2" and (-1,4) "-1,4"

#### Scenario: Coordinate key parsing

- **WHEN** "5,-3" is parsed
- **THEN** the result SHALL be `{ q: 5, r: -3 }`

### Requirement: Cube Coordinate Conversion

The system SHALL convert axial ↔ cube (`x = q`, `z = r`, `y = -q - r`, always `x + y + z = 0`).

#### Scenario: Axial to cube conversion

- **WHEN** (3,2) converts to cube
- **THEN** it SHALL be `{ x: 3, y: -5, z: 2 }` with x + y + z = 0

#### Scenario: Cube to axial conversion

- **WHEN** `{ x: 3, y: -5, z: 2 }` converts to axial
- **THEN** it SHALL be `{ q: 3, r: 2 }`

#### Scenario: Cube coordinate constraint

- **WHEN** cube coordinates are created
- **THEN** x + y + z SHALL be 0 and y SHALL be -q - r

### Requirement: Distance Calculation

Distance SHALL be `max(|dq|, |dr|, |dq + dr|)` (equal to cube `max(|dx|, |dy|, |dz|)`) from exactly one shared `hexDistance` implementation. Every consumer SHALL import it; any other same-named export SHALL be a re-export shim adapting argument shape only, never an independent copy.

#### Scenario: Distance from origin

- **WHEN** distance (0,0) → (3,2) is computed
- **THEN** it SHALL be 5

#### Scenario: Distance calculation formula

- **WHEN** distance is computed
- **THEN** it SHALL be `max(|dq|, |dr|, |dq + dr|)`; (1,1) → (4,3) = 3 and (-2,3) → (2,-1) = 6

#### Scenario: Zero distance

- **WHEN** distance (2,3) → (2,3) is computed
- **THEN** it SHALL be 0

#### Scenario: Cube distance equivalence

- **WHEN** distance is computed in cube coordinates
- **THEN** `max(|dx|, |dy|, |dz|)` SHALL equal the axial result

#### Scenario: Single shared distance implementation

- **GIVEN** modules previously held their own `hexDistance` copies
- **WHEN** any module computes hex distance
- **THEN** it SHALL call the single shared implementation, and every same-named alternative SHALL be a shim returning identical results for any pair

### Requirement: Pixel-Hex Conversion

Exactly one live pixel-to-hex picker and one live hex-to-pixel converter SHALL live in a single layout module. The picker SHALL round through the cube constraint so the result always satisfies q + r + s = 0. No dead or divergent pixel helper SHALL remain; other same-named exports SHALL be re-export shims.

#### Scenario: Picker preserves the cube constraint

- **GIVEN** a pixel near a tile boundary where independently rounded q and r would break q + r + s = 0
- **WHEN** the live picker converts it
- **THEN** the result SHALL satisfy q + r + s = 0 and be the cube-correct nearest hex

#### Scenario: Dead cube-rounding picker is removed

- **GIVEN** an unused cube-rounding picker existed beside the live one
- **WHEN** the codebase is inspected
- **THEN** the dead picker SHALL be deleted and its cube-rounding algorithm SHALL be the live picker's

#### Scenario: Single hex-to-pixel home

- **GIVEN** components previously held their own `hexToPixel` copies
- **WHEN** any component converts hex to pixel
- **THEN** it SHALL import the layout `hexToPixel`, other same-named exports being shims

### Requirement: Neighbor Calculation

Neighbors SHALL be enumerated in six directions N (0), NE (1), SE (2), S (3), SW (4), NW (5), each with an axial delta.

#### Scenario: Six neighbor directions

- **WHEN** directions are listed
- **THEN** they SHALL be N 0, NE 1, SE 2, S 3, SW 4, NW 5, each with an axial delta

#### Scenario: Single neighbor calculation

- **WHEN** the NE (1) neighbor of (2,3) is requested
- **THEN** it SHALL be (3,2)

#### Scenario: All neighbors enumeration

- **WHEN** all neighbors of (0,0) are requested
- **THEN** 6 SHALL return in order N, NE, SE, S, SW, NW, each 1 hex away

#### Scenario: Neighbor coordinates

- **WHEN** all neighbors of (2,3) are requested
- **THEN** they SHALL include (2,2), (3,2), (3,3), (2,4), (1,4), (1,3)

### Requirement: Range Enumeration

The system SHALL enumerate all hexes within range n, count `1 + 3×n×(n+1)`.

#### Scenario: Range 0 from center

- **WHEN** range 0 from (0,0) is requested
- **THEN** only (0,0) SHALL return

#### Scenario: Range 1 from center

- **WHEN** range 1 from (0,0) is requested
- **THEN** 7 hexes SHALL return

#### Scenario: Range 2 from center

- **WHEN** range 2 from (0,0) is requested
- **THEN** 19 hexes SHALL return (1 + 3×2×3)

#### Scenario: Range formula

- **WHEN** range n's count is computed
- **THEN** it SHALL be `1 + 3×n×(n+1)`; range 3 = 37, range 5 = 91

#### Scenario: Range from offset position

- **WHEN** range 2 from (3,2) is requested
- **THEN** every result SHALL be within distance 2 of (3,2)

### Requirement: Ring Enumeration

The system SHALL enumerate hexes at exactly distance r: ring 0 is the center, ring r > 0 has 6×r hexes.

#### Scenario: Ring 0

- **WHEN** ring 0 around (0,0) is requested
- **THEN** only (0,0) SHALL return

#### Scenario: Ring 1

- **WHEN** ring 1 around (0,0) is requested
- **THEN** 6 hexes, all at distance 1, SHALL return

#### Scenario: Ring 2

- **WHEN** ring 2 around (0,0) is requested
- **THEN** 12 hexes, all at distance 2, SHALL return

#### Scenario: Ring size formula

- **WHEN** ring r > 0's size is computed
- **THEN** it SHALL be 6×r; ring 3 = 18, ring 5 = 30

### Requirement: Line Drawing

Lines SHALL be drawn with DDA using cube interpolation, rounding each point to the nearest hex, including both endpoints, with distance + 1 hexes.

#### Scenario: Line from origin to (3,0)

- **WHEN** a line (0,0) → (3,0) is drawn
- **THEN** it SHALL be (0,0), (1,0), (2,0), (3,0)

#### Scenario: Line from origin to (2,2)

- **WHEN** a line (0,0) → (2,2) is drawn
- **THEN** it SHALL have 3 hexes on the path

#### Scenario: Line includes endpoints

- **WHEN** a line (1,1) → (4,3) is drawn
- **THEN** it SHALL start at (1,1) and end at (4,3)

#### Scenario: Zero-length line

- **WHEN** a line (2,3) → (2,3) is drawn
- **THEN** it SHALL contain only (2,3)

#### Scenario: Line interpolation

- **WHEN** any line is drawn
- **THEN** it SHALL use cube interpolation rounded to nearest hex and contain distance + 1 hexes

### Requirement: Angle Calculation

Angles between hexes SHALL be normalized to 0-360° (negatives converted), with 0° North and 90° East. Each facing SHALL cover 60° centered on `facing × 60°`: N −30..+30, NE 30..90, SE 90..150.

#### Scenario: Angle to North

- **WHEN** the angle (0,0) → (0,-1) is computed
- **THEN** it SHALL be ≈ 0°

#### Scenario: Angle to East

- **WHEN** the angle (0,0) → (1,0) is computed
- **THEN** it SHALL be ≈ 90°

#### Scenario: Angle normalization

- **WHEN** any angle is computed
- **THEN** it SHALL be in 0-360 with negatives made positive

#### Scenario: Angle to facing conversion

- **WHEN** angles convert to facings
- **THEN** 30° SHALL give 1 (NE), 90° 2 (SE), 180° 3 (S)

#### Scenario: Facing boundaries

- **WHEN** angles convert to facings
- **THEN** each facing SHALL span 60°: N −30..+30, NE 30..90, SE 90..150

#### Scenario: Facing to angle conversion

- **WHEN** facings convert to center angles
- **THEN** N SHALL give 0°, NE 60°, S 180°

### Requirement: Coordinate Arithmetic

The system SHALL support coordinate add, subtract, scale and equality.

#### Scenario: Coordinate addition

- **WHEN** (2,3) + (1,-1)
- **THEN** the result SHALL be (3,2)

#### Scenario: Coordinate subtraction

- **WHEN** (4,5) − (1,2)
- **THEN** the result SHALL be (3,3)

#### Scenario: Coordinate scaling

- **WHEN** (2,1) × 3
- **THEN** the result SHALL be (6,3)

#### Scenario: Coordinate equality

- **WHEN** (2,3) is compared
- **THEN** it SHALL equal (2,3) and not equal (3,2)

### Requirement: Hex Grid Creation

The system SHALL create hexagonal or rectangular (offset layout) grids whose hexes default to `occupantId = null`, terrain "clear", elevation 0.

#### Scenario: Hexagonal grid creation

- **WHEN** a hexagonal grid of radius 2 is created
- **THEN** it SHALL have 19 hexes, all within distance 2 of origin

#### Scenario: Rectangular grid creation

- **WHEN** a 5 × 4 rectangular grid is created
- **THEN** hexes SHALL be arranged rectangularly using offset coordinates

#### Scenario: Default hex properties

- **WHEN** a new grid hex is created
- **THEN** `occupantId` SHALL be null, terrain "clear", elevation 0

### Requirement: Grid Queries

The system SHALL provide grid queries that respect bounds.

#### Scenario: Get hex by coordinate

- **WHEN** hex (2,3) is requested
- **THEN** it SHALL return if in bounds, else undefined

#### Scenario: Check bounds

- **WHEN** (2,3) is bounds-checked
- **THEN** the result SHALL be whether the hex exists

#### Scenario: Check occupancy

- **WHEN** (2,3) is occupancy-checked
- **THEN** the result SHALL be `occupantId !== null`

#### Scenario: Get occupant

- **WHEN** the occupant of (2,3) is requested
- **THEN** its `occupantId` SHALL return, or null if empty or out of bounds

#### Scenario: Get hexes in range from grid

- **WHEN** range 2 from (3,2) is requested in a grid
- **THEN** only in-grid hexes SHALL return

#### Scenario: Get neighbors from grid

- **WHEN** neighbors of (2,3) are requested in a grid
- **THEN** only in-grid hexes at distance 1 SHALL return

#### Scenario: Find unit hex

- **WHEN** the hex for "unit-123" is requested
- **THEN** the hex with that `occupantId` SHALL return, or undefined if absent

### Requirement: Grid Mutations

Grid mutations SHALL be immutable, returning a new grid and leaving the original unchanged.

#### Scenario: Place unit on hex

- **WHEN** "unit-123" is placed on (2,3)
- **THEN** a new grid SHALL have (2,3) occupied; it SHALL throw if the hex is occupied or missing

#### Scenario: Remove unit from hex

- **WHEN** a unit is removed from (2,3)
- **THEN** a new grid SHALL have (2,3) empty; it SHALL throw if the hex is missing

#### Scenario: Move unit between hexes

- **WHEN** a unit moves (2,3) → (3,3)
- **THEN** a new grid SHALL have (2,3) empty and (3,3) occupied
- **AND** it SHALL throw if the source is empty, the destination occupied, or either hex missing

#### Scenario: Set terrain

- **WHEN** (2,3)'s terrain is set to "woods"
- **THEN** a new grid SHALL carry it; it SHALL throw if the hex is missing

### Requirement: Grid Statistics

The system SHALL report total, occupied and empty counts and list empty or occupied hexes.

#### Scenario: Total hex count

- **WHEN** a radius-3 grid is counted
- **THEN** the total SHALL be 37

#### Scenario: Occupied hex count

- **WHEN** 5 units are placed
- **THEN** occupied count SHALL be 5

#### Scenario: Empty hex count

- **WHEN** 5 of 37 hexes are occupied
- **THEN** empty count SHALL be 32

#### Scenario: Get all empty hexes

- **WHEN** empty hexes are listed
- **THEN** only `occupantId = null` hexes SHALL return

#### Scenario: Get all occupied hexes

- **WHEN** occupied hexes are listed
- **THEN** only `occupantId != null` hexes SHALL return

## Cross-References

### Dependencies

- **terrain-system**: hex terrain types and properties
- **tactical-map-interface**: visual rendering of hex coordinates

### Used By

- **spatial-combat-system**: unit positioning and movement
- **firing-arc-calculation**: line-of-sight and facing calculations
- **movement-system**: pathfinding and movement validation
