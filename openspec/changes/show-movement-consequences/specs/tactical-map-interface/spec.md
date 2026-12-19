## ADDED Requirements

### Requirement: Active movement range

During a local activation the map SHALL show the mover's legal walk and run destinations automatically, using related tints and distinguishable boundaries. The projection SHALL start from the actual mover and respect terrain, facing, spent movement points and viewer-known occupancy.

#### Scenario: Movement begins or passes to the next unit

- **WHEN** a player receives a movement activation
- **THEN** legal walking cells have a pale solid perimeter and additional running cells have a deeper dashed perimeter on the tabletop
- **AND** an inspection of another unit does not transfer the active movement order
- **AND** the range clears on another side's activation or when the window closes

#### Scenario: Evasion at reachable distances

- **WHEN** two neighboring reachable ground cells cross a displacement threshold measured from the starting hex
- **THEN** a dark contour marks the change with its defense bonus
- **AND** no contour advertises a distance beyond the available range
- **AND** contour defense labels stay between 10 and 13 screen pixels high across camera zoom
- **AND** map decorations leave cell and unit input available

#### Scenario: Route total and forecast rolls on the board

- **WHEN** a local player drafts a route and selects a movement mode or previews the only affordable one
- **THEN** one upright Tabletop badge past the route tip shows that mode's canonical total, including posture and the final facing turn, and per-leg chips identify individual leg costs
- **EXCEPT** when Lock In is directly available and the focused mover's readout shows the same selected mode and cost against capacity, Tabletop keeps the final heading arrow and accessible route description at the destination and omits the duplicate price
- **AND** a different focus, missing or mismatched readout, missing final facing or single affordable mode that the player has yet to select keeps the price at the destination
- **AND** when there is room on the tabletop, the total avoids neighboring movement costs while staying on screen
- **AND** if the player has made no selection and there is no single affordable mode to preview, the map shows no route total
- **AND** each route hex where the selected mode forecasts a piloting roll shows one non-interactive warning marker beside the unit, named by the composer's own warning text and counting multiple checks
- **AND** a forecast check without a known hex or off the drafted route stays in the composer's list only

### Requirement: Visible movement commitments

Movement routes SHALL distinguish the selected gait and commitment state independently of hue. Only the player's own preview and the visible orders delivered for this viewer SHALL contribute routes. A viewer SHALL see the same entitled commitments on recovery.

#### Scenario: An order is drafted and locked

- **WHEN** the player previews a ground route, switches from walking to running and locks it
- **THEN** the gait cue changes from a single chevron to a pair
- **AND** a flowing pending route with an open end changes to a steady committed route
- **AND** committed routes remain visible until the movement window closes
- **AND** a committed route shorter than about three and a half hexes also carries a padlock beside its first leg, clear of both units' bases

#### Scenario: Reduced motion and comparison

- **WHEN** reduced motion is enabled or the lesson is scrubbed through a lock
- **THEN** a static pattern and endpoint still distinguish a draft from a commitment
- **AND** one order is drawn once with its actual gait, including a distinct jump or undecided route

#### Scenario: Hidden movement

- **WHEN** a spectator or an opposing seat lacks visibility of a unit
- **THEN** the projection omits hidden paths and identifying details
- **AND** a move refused because of a hidden obstacle does not identify the obstacle

## MODIFIED Requirements

### Requirement: Orbit Inspection View

The tactical command shell SHALL offer Orbit as an opt-in free-camera WebGL inspection of the battle. Orbit SHALL be off by default, SHALL show viewer-visible movement ranges and routes when the board supplies them, SHALL leave attack overlays to Tabletop, and SHALL always offer a way back to the Tabletop play view.

#### Scenario: Orbit is opt-in and remembered

- **GIVEN** the player has never enabled Orbit
- **WHEN** the tactical command shell renders
- **THEN** the SVG map SHALL render and the Orbit toggle SHALL expose `aria-pressed="false"`
- **AND** enabling Orbit SHALL store the choice in the tactical settings store
- **AND** a stored Orbit choice SHALL show Orbit on the next visit when WebGL is available

#### Scenario: Orbit falls back to the playable map

- **GIVEN** Orbit is enabled
- **WHEN** the browser cannot start WebGL or the WebGL context is lost
- **THEN** the playable SVG map SHALL render with a notice naming the reason
- **AND** keyboard focus SHALL move to the Orbit toggle after a lost context
- **AND** turning Orbit off and on again SHALL retry after a lost context

#### Scenario: Orbit shows only its own controls

- **GIVEN** Orbit replaces the playable map
- **WHEN** the map controls render
- **THEN** the Orbit toolbar SHALL offer the Orbit toggle, explain that Tabletop adds attack overlays and provide a Back to Tabletop button
- **AND** the minimap SHALL NOT render

#### Scenario: Orbit shows the drafted route total

- **WHEN** a player selects a movement mode for a drafted route in Orbit
- **THEN** the route status SHALL show the same movement mode, total cost and available final facing as the Tabletop route description
- **AND** with panels closed, the entire status SHALL remain on screen clear of the camera buttons, movement readouts and edge controls on desktop and in both phone orientations

#### Scenario: Back to Tabletop leaves Orbit

- **GIVEN** Orbit replaces the playable map
- **WHEN** the player activates Back to Tabletop
- **THEN** Orbit SHALL turn off
- **AND** the playable map SHALL render in `tabletop`

### Requirement: Reachable Hex Overlay by MP Type

The tactical map interface SHALL render a reachable-hex overlay during the Movement phase for the selected Player-side unit, coloring each tile by the movement type (Walk, Run, Jump) required to reach it using the MegaMek movement palette: Walk cyan, Run yellow, Jump red, and projected illegal/blocked movement dark gray. The overlay SHALL render the envelopes of **all still-affordable Movement Budgets simultaneously** (no player-selected MP type is required) and SHALL recompute against the **remaining** MP of each budget as the composed movement intent consumes it (Live Intersection, per `tactical-movement-intent`). Each overlay state SHALL also carry a non-color encoding so movement legality and movement type remain distinguishable without relying on hue alone.

**Priority**: Critical

#### Scenario: Walk-range tiles rendered cyan

- **GIVEN** a selected unit has 5 walk MP remaining under the composed intent
- **WHEN** the overlay renders
- **THEN** every hex with `mpCost <= 5` via walk SHALL be tinted cyan (`#67e8f9`)
- **AND** each tile SHALL display its MP cost in small text

#### Scenario: Run-range tiles rendered yellow

- **GIVEN** the unit's run budget affords more reach than its walk budget
- **WHEN** the overlay renders
- **THEN** tiles reachable only with run MP SHALL be tinted yellow (`#fef08a`)
- **AND** walk-reachable fallback tiles SHALL retain Walk movement metadata when the Run projection is blocked

#### Scenario: Jump-range tiles rendered red with pattern

- **GIVEN** the unit has an affordable Jump budget
- **WHEN** the overlay renders
- **THEN** landing hexes reachable with jump SHALL be tinted red (`#f87171`) with a distinct diagonal pattern

#### Scenario: Blocked movement projections rendered dark gray

- **GIVEN** a movement projection exists for an illegal or over-capacity destination
- **WHEN** the overlay renders that projected blocked tile
- **THEN** the blocked movement tile SHALL be tinted dark gray (`#64748b`)
- **AND** tiles with no movement projection SHALL have no movement overlay tint

#### Scenario: Blocked tiles carry a non-color encoding

- **GIVEN** a movement projection marks a destination blocked or illegal
- **WHEN** the overlay renders that tile
- **THEN** the tile SHALL render a distinct non-hue encoding (such as a cross-hatch pattern or blocked glyph) in addition to the dark gray tint
- **AND** the encoding SHALL be distinguishable from the jump diagonal pattern

#### Scenario: Walk and run reach distinguishable without hue

- **GIVEN** the overlay renders walk-reachable and run-only-reachable tiles
- **WHEN** the tiles render at a playable zoom level
- **THEN** run-only tiles SHALL carry a non-hue encoding (such as a dashed border) distinguishing them from walk tiles
- **AND** the overlay legend SHALL document the non-color encodings alongside the palette colors

#### Scenario: Envelopes shrink as composed intent consumes budget

- **GIVEN** a unit with Walk 4 / Run 6 and an empty composition renders 4-MP walk and 6-MP run envelopes
- **WHEN** the player composes a 2 MP posture action
- **THEN** the overlay SHALL re-render with at most 2-MP walk and 4-MP run envelopes
- **AND** a budget made entirely unaffordable SHALL have no envelope rendered

#### Scenario: Tabletop shows one cost chip per reachable cell

- **GIVEN** the map is in `tabletop` with Map details off
- **WHEN** a reachable cell renders
- **THEN** it SHALL show at most one chip holding the headline movement type letter and MP cost, such as `R7`
- **AND** the chip text SHALL stay between 10 and 13 screen pixels high across camera zoom, with the chip's 14-unit design height scaled by the same factor
- **AND** when a chip at that size would no longer fit inside its hex, the cell SHALL show no chip and the walk and run band outlines SHALL carry the range
- **AND** the cell SHALL NOT show separate heat, MP cost or projection status badges until Map details is on
- **AND** when a viewer-known unit stands on the next cell toward the viewer, the chip SHALL move to the back edge of its own cell
