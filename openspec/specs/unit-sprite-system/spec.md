# Unit Sprite System Specification

**Status**: Draft
**Version**: 1.1
**Last Updated**: 2026-12-16
**Dependencies**: [tactical-map-interface, unit-entity-model, accessibility-system]
**Affects**: [tactical-map-interface]

---

## Overview

### Purpose

Defines the homemade 2D silhouette sprite system used by the tactical map to render BattleMech unit tokens. The sprite system replaces the Phase-1 MVP abstract coloured-disc marker with per-weight-class × archetype silhouettes that carry a built-in facing indicator, an armor-pip damage overlay, and zoom-aware simplifications.

### Scope

**In Scope:**

- Inline SVG silhouette catalog keyed by weight class × chassis archetype (humanoid biped, quad, LAM)
- Built-in facing indicator (notch / head cue) baked into each SVG so rotation carries it
- Side tint (Player blue, Opponent red, Neutral gray) applied via CSS `currentColor` / `color`
- Selection ring rendered when the unit is the selected unit
- Armor-pip overlay ring with per-location state (full / partial / structure / destroyed / missing)
- Zoom-aware level-of-detail: full silhouette ≥ 0.6×, archetype glyph < 0.6×, pip ring hidden < 0.35×
- Colorblind-safe shape overlay (triangle / square / circle) layered on top of the tint
- Homemade-only asset constraint: no licensed BattleTech or MechWarrior art references
- Procedural tabletop miniatures and their bases for the Tabletop map view

**Out of Scope:**

- Vehicle, infantry, battle armor, protomech, and aerospace sprites (handled by their own unit-system specs)
- Terrain rendering (see terrain-system spec)
- Token click / selection binding (see tactical-map-interface spec — this spec only specifies the renderer)
- Animation of facing changes beyond the 150ms ease-out transition contract

### Key Concepts

- **Archetype**: Chassis layout — humanoid biped, quad, or LAM. Drives sprite id and pip-ring layout.
- **Weight class**: Light / Medium / Heavy / Assault — drives silhouette size and bulk within the chosen archetype.
- **Facing**: One of six hex directions (North, NE, SE, South, SW, NW), each a multiple of 60°.
- **Side tint**: Colour used to distinguish Player vs Opponent vs Neutral; applied via `currentColor` so inline SVGs inherit.
- **Pip location state**: `full | partial | structure | destroyed | missing` — drives pip fill / outline / pattern.
- **Low-zoom glyph**: An abstract archetype-specific shape rendered in place of the silhouette below the zoom threshold.

---

## Requirements

### Requirement: Homemade Silhouette Sprite Catalog

The unit sprite system SHALL provide a homemade (not licensed) 2D silhouette for every combination of weight class and chassis archetype, and SHALL never reference licensed BattleTech or MechWarrior visual assets.

#### Scenario: Sprite exists for every weight x archetype combination

- **GIVEN** a unit with weight class `light | medium | heavy | assault`
- **WHEN** the sprite selector resolves the sprite
- **THEN** exactly one SVG sprite SHALL be returned per combination
- **AND** the sprite file SHALL live under `public/sprites/mechs/`
- **AND** the sprite SHALL be homemade (no licensed art reference)

#### Scenario: Archetype override for quads and LAMs

- **GIVEN** a unit with `isQuad = true`
- **WHEN** the sprite selector resolves the sprite
- **THEN** the quad archetype sprite SHALL be returned
- **AND** biped sprites SHALL NOT be returned for quad units

#### Scenario: Missing archetype falls back to humanoid

- **GIVEN** a unit with no archetype flags set
- **WHEN** the sprite selector resolves the sprite
- **THEN** the humanoid biped sprite for the unit's weight class SHALL be returned

#### Scenario: Replays and online matches draw a mech at its recorded size

- **GIVEN** a battle log that records a BattleMech with its tonnage
- **WHEN** a replay or an online match builds the map token from that log
- **THEN** the token SHALL carry the same weight class a local battle gives that mech
- **AND** a mech recorded without usable tonnage SHALL keep the default medium size

---

### Requirement: Built-in Facing Indicator

Every sprite SHALL include a facing indicator (directional notch or head-rotation cue) baked into the SVG so that rotation carries the indicator with it.

#### Scenario: Facing rotates sprite and indicator together

- **GIVEN** a unit facing direction 2 (120 degrees)
- **WHEN** the sprite renders
- **THEN** the sprite SHALL be rotated by `facing * 60deg` about its center
- **AND** the facing notch SHALL point in the same direction as the rotated sprite's front

#### Scenario: Facing change animates

- **GIVEN** a unit rotates from facing 0 to facing 3
- **WHEN** the new facing is committed
- **THEN** the sprite SHALL animate over 150ms ease-out
- **AND** `prefers-reduced-motion` users SHALL see an instant snap

---

### Requirement: Armor Pip Damage Overlay

Each sprite SHALL be accompanied by an armor-pip overlay ring that visualizes per-location damage state.

#### Scenario: Pip color by location state

- **GIVEN** a unit's right arm has full armor
- **WHEN** the pip ring renders
- **THEN** the RA pip group SHALL render green
- **AND** a location with partial armor SHALL render yellow
- **AND** a location with exposed internal structure SHALL render orange
- **AND** a destroyed location SHALL render with a red outline and no fill

#### Scenario: Quad pip layout differs from biped

- **GIVEN** a quad unit's pip ring
- **WHEN** the ring renders
- **THEN** pip groups SHALL be positioned for Head, CT, Front-Left, Front-Right, Rear-Left, Rear-Right legs
- **AND** arm pip groups SHALL NOT render

#### Scenario: Pip ring simplifies at low zoom

- **GIVEN** the map zoom is below 0.6x
- **WHEN** the pip ring renders
- **THEN** each location SHALL collapse to a single aggregate dot
- **AND** ring rendering SHALL be suppressed entirely below zoom 0.35x

---

### Requirement: Sprite Scaling

Sprites SHALL scale with hex size without losing legibility, and SHALL gracefully simplify at low zoom levels.

#### Scenario: Default scale

- **GIVEN** the map is at zoom 1.0
- **WHEN** a sprite renders
- **THEN** the sprite SHALL occupy approximately 80% of the hex diameter

#### Scenario: Low-zoom simplification

- **GIVEN** the map zoom is below 0.6x
- **WHEN** the sprite renders
- **THEN** the sprite SHALL collapse to an archetype glyph with side tint only
- **AND** the facing indicator SHALL still be visible

---

### Requirement: Side Tint and Selection Ring

The sprite renderer SHALL apply a side tint and render a selection ring when the unit is the currently selected unit.

#### Scenario: Tint by side

- **GIVEN** a unit on the Player side
- **WHEN** the sprite renders
- **THEN** the silhouette SHALL receive a blue tint via CSS filter or feColorMatrix
- **AND** an Opponent unit SHALL receive a red tint
- **AND** a Neutral unit SHALL receive a gray tint

#### Scenario: Colorblind-safe distinction

- **GIVEN** a user with a colorblind simulation mode on
- **WHEN** two sprites from opposing sides render next to each other
- **THEN** the sprites SHALL remain distinguishable via a shape overlay (e.g. triangle vs circle base marker) and not only by tint

#### Scenario: Selection ring

- **GIVEN** a unit is the selected unit in `useGameplayStore`
- **WHEN** the sprite renders
- **THEN** a selection ring SHALL render around the sprite
- **AND** non-selected units SHALL NOT render a ring

---

### Requirement: Armor indicators stay with their token

The BattleMech armor overlay SHALL use the sprite scale and place each visible pip, including its stroke, inside the unit's hex. The positions SHALL remain independent of facing and clear the side marker and short designation. The overlay SHALL leave pointer input to the map.

#### Scenario: Adjacent units

- **WHEN** biped or quad units occupy neighboring hexes with damage indicators visible
- **THEN** neighboring pips remain separated at the shared edge
- **AND** changing facing or selecting a unit does not move its indicators into another hex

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

## Relationships

### Dependencies

- **tactical-map-interface**: Hosts the sprite renderer inside the unit token layer.
- **unit-entity-model**: Supplies `weightClass`, `isQuad`, `isLAM`, `facing`, `side`, `isDestroyed`, and `armorPipState` to the sprite.
- **accessibility-system**: Supplies `prefers-reduced-motion` and colorblind simulation flags consumed by the renderer.

### Implementation Reference

- **MechSprite component**: `src/components/gameplay/sprites/MechSprite.tsx`
- **Armor pip ring**: `src/components/gameplay/sprites/ArmorPipRing.tsx`
- **Mech token integration**: `src/components/gameplay/UnitToken/MechToken.tsx`
- **Sprite catalog**: `public/sprites/mechs/`
- **Tabletop miniature**: `src/components/gameplay/tabletop/TabletopMech.tsx`
- **Tabletop base**: `src/components/gameplay/tabletop/TabletopMech.base.tsx`

---

## Changelog

### Version 1.0 (2026-04-23)

- Initial specification introduced by change `add-mech-silhouette-sprite-set`.
- Defines homemade silhouette catalog, facing indicator, armor pip overlay, side tint, selection ring, and zoom-aware level-of-detail.

### Version 1.1 (2026-12-16)

- Added `Requirement: Tabletop Miniature Models` and `Requirement: Tabletop Miniature Base` via change `add-playable-tabletop-battlefield`
