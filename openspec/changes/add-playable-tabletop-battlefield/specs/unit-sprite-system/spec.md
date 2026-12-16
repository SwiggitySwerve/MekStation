## ADDED Requirements

### Requirement: Tabletop Miniature Models

The unit sprite system SHALL provide original procedural tabletop miniatures for BattleMechs, built from bevelled kit parts and drawn as plain SVG inside the unit's existing token group. The tabletop model and the flat sprite SHALL resolve their silhouette family from the same miniature profile owner. Models SHALL NOT use imported meshes, fetched art, or replicas of licensed designs.

#### Scenario: Flat and tabletop views share one profile

- **GIVEN** a visible BattleMech token
- **WHEN** the flat sprite and the tabletop model resolve their silhouette family
- **THEN** both SHALL use the profile from `resolveMiniatureProfile` for the token's weight bucket, archetype, and known chassis family word

#### Scenario: Sibling scouts read apart

- **GIVEN** a visible Wasp and a visible Stinger stand on neighbouring hexes
- **WHEN** their tabletop models render
- **THEN** both SHALL use the scout profile
- **AND** their kits SHALL differ, fins for the Wasp and pods for the Stinger

#### Scenario: The model turns with heading, camera, and twist

- **GIVEN** a standing BattleMech with facing `f` and a torso twist
- **WHEN** its tabletop model renders at camera heading step `n`
- **THEN** the body SHALL turn by `f + n` heading steps
- **AND** the torso twist SHALL turn the upper body separately from the legs
- **AND** the model faces SHALL be projected, back-face culled, depth-sorted, and shaded on the CPU through the shared tabletop vertex projection

#### Scenario: Destroyed units keep a wreck

- **GIVEN** a visible BattleMech is destroyed
- **WHEN** its tabletop model renders
- **THEN** it SHALL use the wrecked posture

### Requirement: Tabletop Miniature Base

Each visible tabletop BattleMech SHALL stand on a small base with a dark plinth, a team rim, a side shape and a contact shadow. A live unit SHALL show an outlined front wedge. The base SHALL cover the lifted centre of its own hex.

#### Scenario: Figures in a column

- **GIVEN** visible stationary BattleMechs occupy consecutive hexes in a screen column
- **WHEN** the player turns the camera
- **THEN** the miniatures SHALL stagger within their hexes and their identity tags SHALL follow them
- **AND** each selection, movement endpoint and targeting anchor SHALL keep its own lifted hex centre
- **AND** a concealed or moving unit SHALL NOT displace another miniature

#### Scenario: Only reported armor appears on Tabletop

- **GIVEN** a visible tabletop BattleMech has no projected armor data
- **WHEN** its miniature renders
- **THEN** it SHALL show no armor pips
- **AND** a unit with reported data SHALL use the standard armor pip overlay

#### Scenario: Side reads by shape and colour

- **GIVEN** a Player unit and an Opponent unit stand on the tabletop
- **WHEN** their bases render
- **THEN** the Player base SHALL be round and the Opponent base SHALL be hexagonal
- **AND** each rim SHALL use that side's team colour

#### Scenario: Selection ring on the base

- **GIVEN** a unit is the selected unit
- **WHEN** its tabletop base renders
- **THEN** a selection ring SHALL render around the base
- **AND** unselected units SHALL NOT render the ring

#### Scenario: The front wedge follows the projected heading

- **GIVEN** a visible unit with facing `f` at camera heading step `n`
- **WHEN** its base renders
- **THEN** the front wedge SHALL point along the projected heading of `f + n` steps

#### Scenario: A higher foreground tile or an offset base constrains the wedge

- **GIVEN** the next higher hex or the edge of a staggered unit's tile would cut off its front wedge
- **WHEN** the board draws the unit
- **THEN** the entire wedge SHALL move back along its facing until it fits
- **AND** it SHALL keep its shape and point forward

#### Scenario: Fogged contacts get a neutral base only

- **GIVEN** a BattleMech token with a last-known position reaches the miniature renderer under fog
- **WHEN** it renders
- **THEN** only a dashed neutral base SHALL render
- **AND** clipping SHALL use the observed hex
- **AND** no model, wedge, selection ring, or team colour SHALL render
