# Terrain Generation Specification

## Purpose

Deterministic procedural terrain for tactical maps: a seeded LCG, octave Perlin noise for elevation and terrain, biome weights, and preset feature directives. The same seed and config always give the same map, so multiplayer and replay never need to transmit terrain. Terrain types are defined in `terrain-system`; rendering and runtime terrain changes are out of scope.

API: `generateTerrain(config: TerrainGeneratorConfig): IHexTerrain[]` with `{ width, height, biome: 'temperate' | 'desert' | 'arctic' | 'urban' | 'jungle', seed?, presetFeatures? }`.

## Requirements

### Requirement: Seeded Random Number Generation

The system SHALL provide deterministic random numbers from a linear congruential generator: `seed = (seed × 1103515245 + 12345) & 0x7fffffff; value = seed / 0x7fffffff`.

#### Scenario: Same seed produces identical sequence

- **GIVEN** a SeededRandom with seed 12345
- **WHEN** next() is called five times
- **THEN** the sequence SHALL be [0.1644, 0.8147, 0.2654, 0.7351, 0.0391], and a new instance with the same seed SHALL repeat it

#### Scenario: Different seeds produce different sequences

- **THEN** seeds 12345 and 54321 SHALL give different first values

#### Scenario: Random values in valid range

- **THEN** next() SHALL return a value in [0.0, 1.0]

#### Scenario: Seed generation from random source

- **GIVEN** a config with no seed
- **THEN** generateTerrain SHALL draw a seed from Math.random() in [0, 0x7fffffff]

### Requirement: Perlin Noise Generation

The system SHALL generate smooth noise from Perlin gradient vectors, computed once per generation.

#### Scenario: Gradient creation from seeded RNG

- **GIVEN** seed 42 and gridSize 8
- **THEN** createGradients SHALL make 64 unit vectors [cos(angle), sin(angle)] with angles from the seeded RNG

#### Scenario: Perlin noise smoothness

- **THEN** noise at (0.0, 0.0) and (0.1, 0.0) SHALL be similar, without discontinuity

#### Scenario: Perlin noise range

- **THEN** noise SHALL lie in [-1.0, 1.0]

### Requirement: Octave Noise Combination

The system SHALL sum octaves with frequency 2^i and amplitude persistence^i, normalized by the total amplitude.

#### Scenario: Elevation noise with 3 octaves

- **GIVEN** octaves=3, persistence=0.5
- **THEN** octaves SHALL use (frequency, amplitude) (1, 1), (2, 0.5), (4, 0.25), normalized by 1.75

#### Scenario: Terrain noise with 2 octaves

- **GIVEN** octaves=2, persistence=0.5
- **THEN** octaves SHALL use (1, 1), (2, 0.5), normalized by 1.5

### Requirement: Biome Weight Distribution

The system SHALL define `BIOME_WEIGHTS` per biome, each summing to 1.0.

#### Scenario: Temperate biome weights

- **THEN** temperate SHALL be Clear 0.6, LightWoods 0.12, HeavyWoods 0.08, Water 0.1, Rough 0.05, Mud 0.05

#### Scenario: Desert biome weights

- **THEN** desert SHALL be Sand 0.5, Rough 0.3, Clear 0.1, Mud 0.05, LightWoods 0.05

#### Scenario: Arctic biome weights

- **THEN** arctic SHALL be Snow 0.4, Ice 0.3, Clear 0.2, Rough 0.05, Water 0.05

#### Scenario: Urban biome weights

- **THEN** urban SHALL be Pavement 0.4, Building 0.3, Clear 0.2, Rubble 0.1

#### Scenario: Jungle biome weights

- **THEN** jungle SHALL be HeavyWoods 0.4, LightWoods 0.3, Swamp 0.2, Water 0.1

### Requirement: Elevation Calculation

Elevation SHALL be `clamp(floor(normalized × 4), 0, 3)`, where `normalized = (octaveNoise(q × 0.15, r × 0.15, 3 octaves, 0.5) + 1) / 2`; `isLowElevation` is elevation ≤ 1.

#### Scenario: Elevation from noise value

- **GIVEN** a normalized elevation value of 0.5
- **THEN** elevation SHALL be floor(0.5 × 4) = 2

#### Scenario: Low elevation (water-favoring)

- **GIVEN** noise -0.8 (normalized 0.1)
- **THEN** elevation SHALL be 0 and isLowElevation true

#### Scenario: High elevation

- **GIVEN** noise 0.9 (normalized 0.95)
- **THEN** elevation SHALL be 3 and isLowElevation false

#### Scenario: Elevation clamping

- **GIVEN** normalized 1.0
- **THEN** raw elevation 4 SHALL clamp to 3

### Requirement: Terrain Type Selection with Weight Modification

The system SHALL modify biome weights (Water ×2.0 at low elevation, ×0.3 otherwise; LightWoods and HeavyWoods ×1.5 when normalized terrain noise > 0.3), then select by cumulative weight using `roll × totalWeight`.

#### Scenario: Water weight increase at low elevation

- **THEN** temperate Water at low elevation SHALL weigh 0.1 × 2.0 = 0.2

#### Scenario: Water weight decrease at high elevation

- **THEN** temperate Water at high elevation SHALL weigh 0.1 × 0.3 = 0.03

#### Scenario: Woods weight increase with high terrain noise

- **THEN** temperate LightWoods with terrain noise > 0.3 SHALL weigh 0.12 × 1.5 = 0.18

#### Scenario: Weighted random selection

- **GIVEN** cumulative weights [Clear: 0.6, LightWoods: 0.72, ...] and roll 0.5
- **THEN** Clear SHALL be selected

### Requirement: Deterministic Generation with Same Seed

The system SHALL produce identical terrain grids when called with the same seed, width, height, and biome.

#### Scenario: Identical generation with same seed

- **GIVEN** {width: 10, height: 10, biome: 'temperate', seed: 42} twice
- **THEN** every hex SHALL match in coordinate, elevation and terrain type

#### Scenario: Different generation with different seed

- **THEN** seeds 42 and 43 SHALL differ in at least some hexes

#### Scenario: Reproducible multiplayer maps

- **GIVEN** two players with seed 12345, 20×20, 'desert'
- **THEN** both layouts SHALL be identical without terrain transmission

### Requirement: Grid Generation with Correct Dimensions

The system SHALL generate exactly width × height hexes with q in [0, width-1] and r in [0, height-1].

#### Scenario: Small grid generation

- **THEN** 5×5 SHALL give 25 hexes with q, r in [0, 4]

#### Scenario: Large grid generation

- **THEN** 50×50 SHALL give 2500 hexes, all in bounds

#### Scenario: Rectangular grid (non-square)

- **THEN** 20×10 SHALL give 200 hexes with q in [0, 19] and r in [0, 9]

### Requirement: Biome Distribution Accuracy

The system SHALL approximate biome weights over large grids.

#### Scenario: Temperate biome distribution

- **GIVEN** 100×100, 'temperate', seed 999
- **THEN** Clear SHALL be 55-65%, Water 8-12% and HeavyWoods 6-10%

#### Scenario: Desert biome distribution

- **GIVEN** 100×100, 'desert', seed 999
- **THEN** Sand SHALL be 45-55% and Rough 25-35%

### Requirement: Edge Cases and Boundary Conditions

The system SHALL handle edge cases gracefully without errors or invalid data.

#### Scenario: Minimum grid size

- **THEN** 1×1 SHALL give one valid hex

#### Scenario: Very large grid

- **THEN** 200×200 SHALL give 40000 valid hexes

#### Scenario: Boundary hex generation

- **THEN** in a 10×10 grid, every hex at q=0, q=9, r=0 or r=9 SHALL be present with valid elevation and terrain

### Requirement: Terrain Feature Creation

Each hex SHALL get one feature: Water at level 1 with hex elevation clamped to at most 1; all other types at level 0 with full elevation.

#### Scenario: Water terrain feature level

- **THEN** a Water hex SHALL have feature `{ type: Water, level: 1 }`

#### Scenario: Non-water terrain feature level

- **THEN** a Clear hex SHALL have feature `{ type: Clear, level: 0 }`

#### Scenario: Water elevation clamping

- **GIVEN** a Water hex with computed elevation 2
- **THEN** its elevation SHALL be 1, while non-water hexes keep full elevation

### Requirement: Noise Scale Parameters

The system SHALL sample elevation noise at scale 0.15 and terrain noise at scale 0.2.

#### Scenario: Elevation scale

- **THEN** hex (10, 10) SHALL sample elevation noise at (1.5, 1.5)

#### Scenario: Terrain scale

- **THEN** hex (10, 10) SHALL sample terrain noise at (2.0, 2.0)

### Requirement: Preset Feature Directives

`TerrainGeneratorConfig` SHALL accept an optional `presetFeatures` field — an ordered list of `IFeatureDirective` records, each specifying a `type` (`TerrainType`), a `density` (target fraction of grid hexes, `[0, 1]`), and a `clusterSize` (mean cluster radius in hexes). When `presetFeatures` is omitted or empty, `generateTerrain` SHALL produce output identical to base biome generation.

#### Scenario: Generation without presetFeatures is unchanged

- **THEN** a config without `presetFeatures` SHALL match base biome generation for the same width, height, biome and seed

#### Scenario: Directives are accepted and applied

- **GIVEN** a `HeavyWoods` directive at density `0.3`
- **THEN** the grid SHALL contain `HeavyWoods` at a fraction within tolerance of `0.3`

### Requirement: Deterministic Feature Clustering

The feature-application pass SHALL place each directive's hexes as clusters: cluster origins SHALL be drawn from the same seeded RNG used by base generation, and each origin SHALL be grown by seeded flood-fill to approximately `clusterSize` hexes. The full generated map — base pass plus feature pass — SHALL be a deterministic function of the seed.

#### Scenario: Identical seed yields identical clustered map

- **THEN** identical width, height, biome, seed and `presetFeatures` SHALL give identical grids, including feature placements

#### Scenario: Different seed yields different feature placement

- **THEN** changing only the seed SHALL move at least some feature hexes

#### Scenario: Features form clusters, not uniform noise

- **GIVEN** `clusterSize = 4` and density `0.25`
- **THEN** the directive's hexes SHALL form contiguous clusters rather than a uniform scatter

### Requirement: Feature Application Pass

The feature-application pass SHALL run after base biome generation and overlay directive features onto the generated grid. Directives SHALL be applied in a fixed order independent of their order in `presetFeatures` — natural features (`Woods`, `Water`, `Rough`) first, then `Building`, then `Road`, then `Pavement` auto-fill — so that structures override natural terrain deterministically.

#### Scenario: Structures override natural terrain

- **GIVEN** overlapping `HeavyWoods` and `Building` clusters
- **THEN** overlap hexes SHALL be `Building`

#### Scenario: Application order is independent of directive order

- **THEN** the same directives in different list orders with the same seed SHALL give identical grids

### Requirement: Structure Placement

The terrain generator SHALL place represented structure features deterministically from seeded preset feature directives.

#### Scenario: Generated building components expose stable identity

- **GIVEN** directives generate buildings
- **WHEN** building overlay and road carving finish
- **THEN** every remaining building hex SHALL have a positive building level and a stable `buildingId`
- **AND** orthogonally connected building hexes SHALL share one `buildingId`, and separate components SHALL have distinct ids

### Requirement: Preset Map Distinctness

Two different presets generated at the same seed, width, height, and biome SHALL produce measurably different terrain. A terrain-type histogram of one preset's grid SHALL differ from the other's beyond a defined tolerance, so that no two distinct presets yield statistically identical maps.

#### Scenario: Sparse and dense forest presets differ

- **THEN** `LIGHT_FOREST` and `DENSE_FOREST` at the same seed, size and biome SHALL differ in `LightWoods` + `HeavyWoods` fraction beyond tolerance

#### Scenario: Open and industrial presets differ

- **THEN** `OPEN_PLAINS` and `INDUSTRIAL_COMPLEX` histograms SHALL differ beyond tolerance, and only `INDUSTRIAL_COMPLEX` SHALL contain `Building` hexes
