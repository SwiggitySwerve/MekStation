# Terrain System Specification

## Purpose

Terrain types and their mechanical effects in tactical combat: per-motive movement cost, to-hit modifiers, cover, heat, LOS blocking, feature stacking and elevation change. A hex is `{ coordinate, elevation, features[] }` and each feature is `{ type, level, constructionFactor?, isOnFire?, isFrozen? }`. Advanced TacOps terrain (magma, ultra-heavy woods), weather and terrain transformation are out of scope; rendering belongs to `tactical-map-interface`.

Sources: TechManual pp.25-35; Total Warfare pp.58-72; Tactical Operations pp.55-68.

## Terrain Properties Table

To-hit, heat, cover and LOS values per `src/types/gameplay/TerrainProperties.ts` (movement costs are in the requirements below):

| Terrain    | To-Hit Intervening | To-Hit Target In | Heat | Cover   | Blocks LOS |
| ---------- | ------------------ | ---------------- | ---- | ------- | ---------- |
| LightWoods | +1                 | +1               | 0    | Partial | No         |
| HeavyWoods | +2                 | +2               | 0    | Full    | Yes        |
| Water      | +0                 | -1               | -2   | Partial | No         |
| Swamp      | +0                 | +1               | 0    | None    | No         |
| Building   | +1                 | +1               | 0    | Partial | Yes        |
| Fire       | +0                 | +0               | +5   | None    | No         |
| Smoke      | +1                 | +1               | 0    | Partial | No         |

All other types have no to-hit, heat, cover or LOS effect. A feature's level must fit its type: light woods is always level 1, and water depth runs 0-10. Fire cannot coexist with water. Partial hexes at the map edge are impassable.

## Requirements

### Requirement: Terrain Type Enumeration

The system SHALL define an enumeration of terrain types matching TechManual categories.

#### Scenario: All TechManual terrain types present

- **GIVEN** the TerrainType enumeration
- **THEN** it SHALL include Clear, Pavement, Road, LightWoods, HeavyWoods, Rough, Rubble, Water, Building, Sand, Mud, Snow, Ice, Swamp, Bridge, Fire and Smoke

### Requirement: Movement Cost by Terrain

The system SHALL compute MP cost as 1 base + terrain entry cost + elevation change, by terrain type, level and movement type. Per-motive entry costs SHALL mirror MegaMek `Terrain.movementCost`: swamp charges +1 to biped/quad meks and +2 to tracked/wheeled vehicles with hover/WiGE exempt; sand charges +1 only to non-dune-buggy wheeled vehicles; mud charges +1 with hover/WiGE/naval exempt; ice charges +1 with hover/WiGE exempt; level-1 snow charges +1 to wheeled vehicles only while level-2 snow charges +1 to all motives except hover/WiGE; ultra rough (level 2) and ultra rubble (level 6) charge +2 instead of +1. Light woods +1, heavy woods +2, water +1 and rough/rubble +1 apply to walking units. Jumping ignores ground terrain (1 MP per hex).

#### Scenario: Clear terrain base cost

- **THEN** Clear SHALL cost 1 MP for any movement type

#### Scenario: Light Woods walking cost

- **THEN** walking into LightWoods (level 1) SHALL cost 2 MP

#### Scenario: Heavy Woods walking cost

- **THEN** walking into HeavyWoods (level 2) SHALL cost 3 MP

#### Scenario: Jump ignores terrain

- **THEN** jumping into HeavyWoods SHALL cost 1 MP

#### Scenario: Water walking cost

- **THEN** walking into Water SHALL cost 2 MP

#### Scenario: Rough terrain cost

- **THEN** walking into Rough SHALL cost 2 MP

#### Scenario: Wheeled vehicles on sand

- **THEN** non-dune-buggy Wheeled movement into Sand SHALL cost 2 MP

#### Scenario: Meks cross sand freely

- **THEN** Walk, Tracked or Hover movement into Sand SHALL cost 1 MP (sand penalizes only wheeled vehicles and foot-bound infantry)

#### Scenario: Swamp costs per motive

- **THEN** Swamp SHALL cost 2 MP for Walk/Run, 3 MP for Tracked/Wheeled and 1 MP for Hover

#### Scenario: Hover ignores swamp and mud

- **THEN** Hover movement into Swamp or Mud SHALL cost 1 MP

#### Scenario: Ice charges ground motives

- **THEN** Walk or Tracked movement into Ice SHALL cost 2 MP and Hover SHALL cost 1 MP

### Requirement: To-Hit Modifiers

The system SHALL total the intervening modifier of each hex on the line of fire plus the target-hex modifier, per the Terrain Properties Table.

#### Scenario: Intervening light woods

- **THEN** each intervening light woods hex SHALL add +1

#### Scenario: Intervening heavy woods

- **THEN** each intervening heavy woods hex SHALL add +2

#### Scenario: Target in light woods

- **THEN** a target in light woods SHALL add +1

#### Scenario: Target in heavy woods

- **THEN** a target in heavy woods SHALL add +2

#### Scenario: Target in water

- **THEN** a target standing in water SHALL apply -1

#### Scenario: Smoke intervening

- **THEN** each intervening smoke hex SHALL add +1

### Requirement: Cover Levels

The system SHALL classify terrain into cover levels for partial/full cover determination. Swamp SHALL NOT grant cover: MegaMek's partial-cover sources are intervening elevation, buildings, and depth-1 water — swamp is not among them.

#### Scenario: No cover in clear terrain

- **THEN** Clear SHALL give cover NONE

#### Scenario: Partial cover in light woods

- **THEN** LightWoods SHALL give cover PARTIAL

#### Scenario: Full cover in heavy woods

- **THEN** HeavyWoods SHALL give cover FULL

#### Scenario: Partial cover in water

- **THEN** standing in Water SHALL give cover PARTIAL

#### Scenario: No cover in swamp

- **THEN** Swamp SHALL give cover NONE, with no +1 partial-cover modifier and no partial-cover leg-hit conversion

### Requirement: Heat Effects

The system SHALL apply terrain heat effects in the Heat Phase.

#### Scenario: Water cooling

- **THEN** a BattleMech standing in Water SHALL gain 2 heat sink capacity

#### Scenario: Fire hex heat

- **THEN** a BattleMech standing in a Fire hex SHALL gain 5 heat

### Requirement: Line of Sight Blocking

The system SHALL determine LOS blocking from terrain type, level and elevation.

#### Scenario: Heavy woods blocks LOS

- **THEN** an intervening HeavyWoods hex SHALL block LOS unless the attacker or target is high enough to see over it

#### Scenario: Building blocks LOS

- **THEN** an intervening Building SHALL block LOS based on building height against the unit elevations

#### Scenario: Elevation allows seeing over

- **GIVEN** an attacker at elevation 3, a target at elevation 0 and level 2 woods between them
- **THEN** LOS SHALL NOT be blocked

#### Scenario: Light woods does not block

- **THEN** intervening LightWoods SHALL NOT block LOS

### Requirement: Terrain Feature Stacking

The system SHALL support multiple terrain features per hex (e.g., road through woods). Movement cost SHALL sum the entry costs of every terrain feature in the hex (per MegaMek `Hex.movementCost`), except that a pavement, road, or bridge surface bypasses the terrain sum entirely and water depth costs are applied separately. To-hit modifiers stay cumulative.

#### Scenario: Road through woods

- **GIVEN** a hex with Road and LightWoods
- **THEN** movement along the road SHALL add 0 MP, but woods to-hit modifiers SHALL still apply

#### Scenario: Water under ice

- **GIVEN** a hex with Water and Ice
- **THEN** Ice SHALL be the primary terrain for movement and ice-breaking rules SHALL apply by unit weight

#### Scenario: Building with basement

- **GIVEN** a Building at elevation 2 with a basement at depth 1
- **THEN** both above- and below-ground features SHALL be tracked

#### Scenario: Multi-feature hexes sum entry costs

- **GIVEN** a hex with Rough (level 1) and LightWoods (level 1)
- **THEN** walking SHALL cost 3 MP
- **AND** a hex with a pavement, road or bridge surface SHALL cost 1 MP base only

### Requirement: Elevation Change Cost

The system SHALL add 1 MP per level of elevation change; Walk/Run SHALL NOT climb 3 or more levels (jump is required).

#### Scenario: One level elevation change

- **THEN** elevation 0 to 1 SHALL add +1 MP

#### Scenario: Two level elevation change

- **THEN** elevation 0 to 2 SHALL add +2 MP

#### Scenario: Three+ level elevation prohibited

- **THEN** elevation 0 to 3 SHALL be prohibited for Walk/Run

### Requirement: Combat Sessions Use Configured Terrain Grid

Playable tactical combat sessions SHALL resolve against a canonical `IHexGrid` derived from generated/imported terrain or encounter presets.

#### Scenario: Generated quick-game terrain feeds the engine

- **GIVEN** a quick game whose generated scenario has `generatedMap`
- **WHEN** auto-resolve or spectator mode starts
- **THEN** `GameEngine` SHALL use an `IHexGrid` converted from that map for movement, LOS, heat and AI pathing

#### Scenario: Encounter terrain presets feed the engine

- **GIVEN** an encounter or skirmish with a map radius and terrain preset
- **WHEN** interactive, spectator, auto-resolve or skirmish launch starts
- **THEN** `GameEngine` SHALL receive a deterministic grid for that radius and preset, and the rendered map SHALL use the same grid

#### Scenario: Missing terrain falls back to clear grid

- **GIVEN** no generated map or preset
- **THEN** the engine MAY fall back to a clear axial grid that still uses the configured radius

### Requirement: Integrated Terrain And Elevation Projection

Terrain and elevation projection SHALL come from shared battlefield state for movement, combat, LOS, visibility, top-down labels, and isometric stack rendering rather than duplicated view-only interpretations.

#### Scenario: Terrain and elevation remain consistent across projections

- **GIVEN** a hex with terrain features, water depth, building levels, smoke/fire levels, wreck state or elevation
- **WHEN** movement, combat, LOS, top-down labels, hover explanations or isometric rendering inspect it
- **THEN** each SHALL report compatible terrain/elevation facts, top-down labels SHALL keep the elevation readable, and isometric layers and occluder/depth metadata SHALL reflect the same vertical facts

### Requirement: Terrain Type Visual Metadata

Each terrain type SHALL declare a `visualKey` that identifies the art asset used for rendering.

#### Scenario: visualKey present on every terrain type

- **THEN** every terrain type SHALL expose a `visualKey` that matches a `terrainVisualMap` entry and stays stable across persistence

#### Scenario: Density variants expose distinct visualKeys

- **GIVEN** density variants (woods light/heavy; building light/medium/heavy/hardened)
- **THEN** each variant SHALL map to its own key independent of runtime state
