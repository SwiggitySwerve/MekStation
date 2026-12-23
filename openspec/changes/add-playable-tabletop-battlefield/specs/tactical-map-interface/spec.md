## ADDED Requirements

### Requirement: Tabletop Play View

The tactical map interface SHALL render the `tabletop` projection as an orthographic raised board inside the same SVG map that owns hit testing, camera gestures, token tweens, annotations, and overlays. One projection owner SHALL supply the depth factor, the camera heading, the signed elevation lift, the lifted hex centres, the screen-upright transform, and the camera fit. The view SHALL NOT require WebGL and SHALL NOT change rules, events, replays, or saved preferences.

#### Scenario: Ground plane uses one orthographic tilt

- **GIVEN** the map is in `tabletop` at camera heading step `n`
- **WHEN** the projection layer renders
- **THEN** its transform SHALL rotate the ground by `n × 60` degrees and then scale its vertical axis by 0.76
- **AND** the layer SHALL expose projection mode `tabletop` and rotation step `n`

#### Scenario: Signed elevation uses one board-wide step

- **GIVEN** a board whose largest elevation difference between adjacent hexes is `d`
- **WHEN** the tabletop projection is built
- **THEN** every hex top SHALL rise by its signed ground elevation times `min(12, 22 / max(1, d))` world units
- **AND** a negative elevation SHALL sit below level 0 by the same step
- **AND** building levels SHALL NOT change the height of a hex top
- **AND** a board hex without terrain data SHALL sit at level 0

#### Scenario: Six headings keep the same battlefield

- **GIVEN** the map is in `tabletop`
- **WHEN** the player rotates through all six camera headings
- **THEN** each step SHALL turn the board by 60 degrees
- **AND** returning to the first heading SHALL restore the original projection transform
- **AND** a click on a hex top at any heading SHALL report that hex's axial coordinate

#### Scenario: A camera turn preserves the inspected hilltop

- **GIVEN** a player has panned and zoomed to centre the raised top of a hex in the tabletop view
- **WHEN** the player rotates through the six headings and the map bounds allow the camera to follow that point
- **THEN** each turn SHALL keep the same point on the lifted hex top at the centre of the viewport
- **AND** the selected zoom SHALL stay unchanged

#### Scenario: Tokens and paths stand on lifted centres

- **GIVEN** a unit stands on a raised or lowered hex in `tabletop`
- **WHEN** its token renders or animates along a path
- **THEN** the token position, each tween point, and each jump arc endpoint SHALL use the lifted centre of its hex
- **AND** the camera fit SHALL frame the lifted hex centres from the same projection owner

### Requirement: Tabletop Raised Terrain Picking and Occlusion

The `tabletop` view SHALL paint hex cells far to near in camera depth order and SHALL draw only the side walls that a lower neighbour exposes. Each hex top SHALL remain its own pointer target. A visible side wall SHALL take pointer input for the hex above it. Scenery props, ground detail, the board surround, and identity tags SHALL NOT take pointer input.

#### Scenario: Hex tops keep a visible margin at steep edges

- **GIVEN** adjacent hexes differ by the largest elevation difference on the board
- **WHEN** the board renders at any of the six camera headings
- **THEN** the projection SHALL report a base clearance between 4.32 and 26.33 world units for every hex
- **AND** no nearer raised hex top SHALL cover the lifted centre of a farther hex

#### Scenario: Side walls belong to the upper hex

- **GIVEN** a raised hex exposes a side wall above a lower neighbour
- **WHEN** the player clicks that wall
- **THEN** the map SHALL report the axial coordinate of the raised hex

#### Scenario: Decoration leaves input to the board

- **GIVEN** the board renders scenery, ground detail, a board surround, and identity tags
- **WHEN** the pointer moves over any of them
- **THEN** each of those elements SHALL have pointer events disabled
- **AND** the hex top or unit beneath SHALL receive the hover or click

#### Scenario: Unit bases clip behind higher foreground ground

- **GIVEN** a unit stands behind a nearer hex whose top is higher
- **WHEN** the board renders
- **THEN** the unit base SHALL be clipped where that foreground ground covers it
- **AND** the unit figure and its identity tag SHALL draw above the terrain

#### Scenario: A step remains visible from either side

- **GIVEN** adjacent hexes have different ground elevations
- **WHEN** the player turns the camera
- **THEN** a narrow highlight SHALL mark the higher lip even when the side wall faces away
- **AND** level neighbours SHALL have no such highlight

#### Scenario: Occupied hexes keep props clear

- **GIVEN** a unit the viewer can see or a displayed stale contact stands on a wooded or built hex
- **WHEN** the tile renders
- **THEN** props on that hex SHALL stay short and clear of the unit's base
- **AND** the occupied set SHALL use viewer-known positions only
- **AND** a neutral inset outline SHALL identify each occupied tile without intercepting a pointer

#### Scenario: Off-board surround stays subdued

- **GIVEN** the map is in `tabletop`
- **WHEN** the area outside the playable board renders
- **THEN** a non-interactive subdued near field and far field SHALL continue the terrain past the board edge
- **AND** the flat board border used by other modes SHALL NOT render

### Requirement: Tabletop Identity Tags

The `tabletop` view SHALL draw one screen-upright identity tag for each unit the viewer can currently see. Each tag SHALL show a direction arrow in its own dark well, a short display name when space allows, and the unit's side by both colour and shape. Tags SHALL keep text at least 11 CSS pixels high and direction wells at least 14 CSS pixels wide at every zoom level, and SHALL take no pointer input.

#### Scenario: Tags stay upright at every heading

- **GIVEN** the map is in `tabletop`
- **WHEN** the camera rotates or zooms
- **THEN** each tag SHALL stay upright on screen at a fixed CSS pixel size
- **AND** each tag arrow SHALL follow the unit's projected facing

#### Scenario: A wide name fits its plate

- **GIVEN** the browser can measure the tag font
- **WHEN** the map lays out a full or shortened name
- **THEN** the plate SHALL allow for the measured bold text at the displayed size
- **AND** if the font cannot be measured the label layout SHALL use its character estimate

#### Scenario: Matching designs get ordinals

- **GIVEN** one side fields two visible units of the same chassis
- **WHEN** their tags render
- **THEN** each tag SHALL show the chassis name with a stable per-side ordinal such as `Wasp 2`
- **AND** hidden and last-known contacts SHALL NOT count toward the ordinal

#### Scenario: Crowded tags keep every direction

- **GIVEN** several visible units stand close together
- **WHEN** tags are placed in priority order of selected, active, target, and then stable order
- **THEN** each tag SHALL take the first anchor slot that covers no placed tag and no other unit's model or direction chip
- **AND** a tag SHALL shorten its name, then drop its name, before its direction chip is dropped
- **AND** every visible live unit SHALL keep its direction chip
- **AND** no tag SHALL sit on its own unit's head

#### Scenario: The top of the viewport clips a preferred label position

- **GIVEN** a stationary figure can be seen but its normal plate would extend above the visible map
- **WHEN** zoom or pan settles
- **THEN** the map SHALL try a fully visible compact plate or direction chip
- **AND** a figure outside the visible map SHALL NOT leave a detached label on the edge

#### Scenario: Moving units hand their tag to the moving pose

- **GIVEN** a visible unit is playing a movement animation
- **WHEN** tags render
- **THEN** the static tag for that unit SHALL hide until the animation ends

#### Scenario: A tag moved off the head keeps a leader

- **GIVEN** a nearer raised cliff or neighbour blocks a unit's head slots
- **WHEN** its tag takes a side slot
- **THEN** the tag SHALL keep its name and draw a short leader toward its unit
- **AND** the tag SHALL NOT cover a foreground unit raised on the cliff

#### Scenario: Tags keep off movement cost chips

- **GIVEN** Map details is off and reachable cells near a visible unit show cost chips
- **WHEN** the unit's tag is placed
- **THEN** the tag SHALL take a head slot clear of every chip, lifting a head plate by no more than a bounded distance
- **AND** a leader that would cross a chip SHALL be dropped
- **AND** when every named slot meets a chip the tag SHALL keep its plain placement rather than lose its name
- **AND** dodging a chip SHALL NOT make the tag cover another unit's model or tag
- **AND** hidden contacts SHALL add no chip keep-outs, and with Map details on the chips SHALL NOT move tags

#### Scenario: The chosen target is marked on its tag

- **GIVEN** the player has chosen an attack target that the viewer can see
- **WHEN** tags render
- **THEN** only that unit's tag SHALL show target brackets with a `Target` caption, and its accessible name SHALL end with `chosen target`
- **AND** other valid targets SHALL keep plain tags
- **AND** hidden, last-known and destroyed units SHALL never be marked
- **AND** the marker SHALL leave the plate size and slot unchanged and SHALL take no pointer input
- **AND** tag layout SHALL keep the caption clear of the viewport's top edge and of neighbouring tags

### Requirement: Tabletop Fog Privacy

The `tabletop` view SHALL apply the viewer visibility boundary before it reads any unit name, chassis, weight, pose, or heading. A last-known contact SHALL render only a neutral contact mark at its recorded position, and a contact with no viewer-known position SHALL render nothing.

#### Scenario: Last-known contact shows no heading

- **GIVEN** an enemy is shown at a last-known position in `tabletop`
- **WHEN** its token renders
- **THEN** it SHALL render the neutral stale contact symbol without an observed facing
- **AND** no miniature model and no identity tag SHALL render for it

#### Scenario: Unknown positions stay out of previews

- **GIVEN** an enemy's current position is hidden from the viewer
- **WHEN** the player examines movement, targeting, selection, a map layer or the camera
- **THEN** the hidden position SHALL NOT affect the preview or the response to an apparently empty hex
- **AND** a contact with no observed position SHALL have no marker
- **AND** resolving a submitted order SHALL still use the authoritative state

#### Scenario: Unseen movement draws nothing

- **GIVEN** a movement animation is queued for a unit the viewer cannot see
- **WHEN** the animation plays in `tabletop`
- **THEN** no path, tween pose, or heading SHALL be drawn for that unit
- **AND** the queued animation SHALL still complete

#### Scenario: Keyboard cursor withholds hidden names

- **GIVEN** the keyboard hex cursor rests on a displayed stale contact
- **WHEN** the cursor announcement updates
- **THEN** it SHALL name the unit `Unknown contact`

#### Scenario: Hover counts unknown contacts without naming them

- **GIVEN** a hovered hex holds a visible enemy and two hidden or last-known contacts
- **WHEN** the compact hover reading renders
- **THEN** its target line SHALL read `Target: Wasp + 2 unknown contacts`, naming the visible unit by its tag name
- **AND** it SHALL NOT show the contacts' names, unit ids or recorded hexes
- **AND** a hover whose only target is hidden SHALL read `Target: Unknown contact`

### Requirement: Tabletop Player Detail

The `tabletop` view SHALL show a compact player reading by default and SHALL offer a Map details toggle that restores the full diagnostic cell badges, hover tooltips and firing-arc shading. The toggle SHALL change presentation only. It SHALL NOT change hex accessible names, map order, the keyboard description, movement options, targets or rules. Other projection modes SHALL always show full detail and SHALL NOT offer the toggle.

#### Scenario: Map details restores the full reading

- **GIVEN** the map is in `tabletop`
- **WHEN** the map controls render
- **THEN** a `Map details` button SHALL expose `aria-pressed="false"`
- **AND** pressing it SHALL show each cell's heat, MP cost and projection status badges and the full hover tooltip
- **AND** each hex's accessible name SHALL stay the same in both states
- **AND** switching to `topDown` SHALL show the full detail without the toggle

#### Scenario: Compact hover reads as play information

- **GIVEN** Map details is off
- **WHEN** the player hovers a reachable hex
- **THEN** the tooltip SHALL lead with the mode, MP and heat, such as `Run · 7 MP · Heat +2`, and its terrain and elevation, such as `Pavement · Elevation +1`
- **AND** it SHALL show the same MP figure once
- **AND** it SHALL NOT show projection, channel, source or MegaMek reference prose

#### Scenario: Compact hover lists real alternatives once

- **GIVEN** Map details is off and a hovered hex offers more than one movement mode
- **WHEN** the tooltip renders
- **THEN** each mode other than the headline SHALL appear once with its own cost and heat, such as `Run 8 MP · Heat +2`, or its blocked reason, such as `Jump blocked: Jump path exceeds 5 MP`
- **AND** the headline mode SHALL NOT repeat in the alternatives
- **AND** options identical to the headline SHALL collapse into it

#### Scenario: Compact hover keeps the reasons that matter

- **GIVEN** Map details is off
- **WHEN** the player hovers a blocked, hazardous, unreachable or targeted hex
- **THEN** the tooltip SHALL keep the blocked or unreachable reason, terrain hazard damage, and line-of-sight reason
- **AND** a target line SHALL name a visible target by its tag name and count ready weapons, such as `Weapons: 3 ready`, without unit or weapon ids

#### Scenario: Empty cells stay quiet

- **GIVEN** Map details is off and a friendly unit with weapons is selected
- **WHEN** the board renders
- **THEN** combat badges SHALL appear only on cells that hold a target
- **AND** turning Map details on SHALL restore combat badges on the other cells in range

### Requirement: Tabletop Keyboard Hex Cursor

When the `tabletop` map has keyboard focus the tactical map interface SHALL provide a hex cursor that moves with the arrow keys in screen directions at the current camera heading and offers the same hover and click actions as the pointer.

#### Scenario: Arrow keys move in screen directions

- **GIVEN** the `tabletop` map has keyboard focus
- **WHEN** the player presses an arrow key
- **THEN** Up and Down SHALL move the cursor to the neighbour above or below on screen
- **AND** Left and Right SHALL move it diagonally up, and with Shift held diagonally down
- **AND** the first move SHALL start from the selected unit's viewer-known hex, or from the board centre
- **AND** the cursor SHALL stay on the board
- **AND** the hover explanation SHALL update for the cursor hex

#### Scenario: Enter and Escape act on the cursor hex

- **GIVEN** the cursor rests on a hex
- **WHEN** the player presses Enter
- **THEN** the map SHALL select the unit on that hex, or the hex when no unit stands there
- **AND** Shift with Enter SHALL select the hex even when a unit stands there
- **AND** Escape, losing focus, or a pointer press SHALL clear the cursor

#### Scenario: The camera follows only at the frame edge

- **GIVEN** the cursor moves toward the edge of the visible map
- **WHEN** it leaves the padded visible frame
- **THEN** the camera SHALL centre on the cursor hex without animation
- **AND** moves inside the frame SHALL NOT move the camera

#### Scenario: Keys are described for assistive technology

- **GIVEN** the map is in `tabletop`
- **WHEN** assistive technology reads the map
- **THEN** the map SHALL expose a description naming the arrow, Shift, Enter, Escape, Q, and E keys
- **AND** keys with Ctrl, Alt, or Meta SHALL pass to the existing camera and map shortcuts

### Requirement: Orbit Inspection View

The tactical command shell SHALL offer Orbit as an opt-in free-camera WebGL inspection of the battle. Orbit SHALL be off by default, SHALL carry no movement or attack overlays, and SHALL always offer a way back to the Tabletop play view.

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
- **THEN** only the Orbit toggle, a notice that movement and attack overlays are missing, and a Back to Tabletop button SHALL render
- **AND** the minimap SHALL NOT render

#### Scenario: Back to Tabletop leaves Orbit

- **GIVEN** Orbit replaces the playable map
- **WHEN** the player activates Back to Tabletop
- **THEN** Orbit SHALL turn off
- **AND** the playable map SHALL render in `tabletop`

## MODIFIED Requirements

### Requirement: Pan and Zoom Controls

The tactical map SHALL use the shared camera controls for mouse, touch, toolbar and keyboard input. The zoom limits SHALL follow the Camera Zoom requirement in the camera-controls specification.

#### Scenario: Zoom around the pointer

- **GIVEN** the pointer is on a visible hex
- **WHEN** the player scrolls the wheel
- **THEN** each upward step SHALL multiply zoom by 1.1 and each downward step SHALL multiply it by 0.9
- **AND** the point under the pointer SHALL remain fixed within a pixel until a camera limit is reached

#### Scenario: Inputs share the same limits

- **GIVEN** a player has used the keyboard, wheel, toolbar or pinch gesture
- **WHEN** the player switches input methods
- **THEN** zoom in SHALL never decrease the current zoom and zoom out SHALL never increase it
- **AND** the toolbar SHALL use a factor of 1.2 and its reciprocal
- **AND** the keyboard SHALL use a factor of 1.1 and its reciprocal

#### Scenario: Pan the board

- **GIVEN** a player presses the primary or middle mouse button over the map
- **WHEN** the player drags the pointer
- **THEN** the camera SHALL pan with the drag within its bounds
- **AND** releasing the pointer or losing window focus SHALL end the drag

#### Scenario: Reset view

- **GIVEN** the player has changed the heading, pan or zoom
- **WHEN** the player resets the view
- **THEN** the camera SHALL return to heading zero and fit viewer-known units within the available play area
- **AND** when no fit is available the map SHALL centre on the origin at 1× zoom

---

### Requirement: Minimap Panel

The tactical map interface SHALL render a minimap panel in the top-right
corner of the map area showing the board's real outline, unit positions,
and the current camera viewport. At desktop width the panel SHALL sit
to the left of the right tray.

#### Scenario: Minimap dimensions and placement

- **GIVEN** the combat surface is rendering
- **WHEN** the minimap renders
- **THEN** it SHALL be positioned 12px from the top and right edges of the map area
- **AND** at desktop width it SHALL be offset left by the right tray width
- **AND** its frame SHALL follow the board's aspect with a longest side of at most 184 pixels
- **AND** it SHALL include a tactical surface backdrop with a subtle drop shadow

#### Scenario: Minimap in a narrow or short play area

- **GIVEN** there is too little space for the full minimap
- **WHEN** the play area changes size
- **THEN** the minimap frame SHALL fit within 35% of the play area width and 50% of its height
- **AND** if this would leave the longest side under 88 pixels it SHALL become invisible and inert until space returns

#### Scenario: Minimap yields to the map toolbar

- **GIVEN** the map area is too narrow for the minimap to clear the map view controls
- **WHEN** the minimap measures its position
- **THEN** it SHALL stay laid out and become invisible and inert
- **AND** it SHALL reappear when the map area again leaves room for it

#### Scenario: Unit dots by side

- **GIVEN** the minimap is visible
- **WHEN** unit dots render
- **THEN** each unit SHALL render as a dot at its viewer-known position colored by side (Player
  blue, Opponent red, Neutral gray)
- **AND** dot size SHALL scale with unit type for units the viewer can see
- **AND** hidden or last-known contacts SHALL use the neutral contact size and name

#### Scenario: Camera viewport rectangle

- **GIVEN** the main camera is zoomed in on part of the map
- **WHEN** the minimap renders
- **THEN** a bordered rectangle SHALL render on the minimap
  representing the current camera viewport
- **AND** the rectangle SHALL update live as the camera pans/zooms

#### Scenario: Tabletop minimap matches the main camera

- **GIVEN** the map is in `tabletop` at any camera heading
- **WHEN** the minimap renders
- **THEN** its board SHALL show every hex top at the main camera's heading and lifted position
- **AND** raised and lowered hexes SHALL render as outlined faces
- **AND** unit dots and minimap clicks SHALL use the same lifted hex centres as the main map

#### Scenario: Minimap hides during Orbit

- **GIVEN** the Orbit inspection view replaces the playable map
- **WHEN** the map overlays render
- **THEN** the minimap SHALL NOT render

### Requirement: Tactical Command Shell Slots

The tactical map interface SHALL provide a map-first command shell with named slots for combat information and controls.

#### Scenario: Live player controls leave the battlefield full size
- **GIVEN** a local skirmish, solo campaign or hosted player seat with sequenced turns
- **WHEN** the command shell mounts on desktop or touch
- **THEN** the interactive map SHALL fill the available window
- **AND** the round and phase button SHALL open turn order for both forces
- **AND** the Mech name SHALL open the team roster
- **AND** orders, inspection and map tools SHALL open at the edges without resizing the board
- **AND** the minimap cluster SHALL be reachable without covering the active unit token

#### Scenario: Earlier simultaneous orders and GM intervention retain their slots
- **GIVEN** a simultaneous-order session or a GM intervention at desktop width
- **WHEN** the command shell mounts
- **THEN** the center region SHALL be the interactive map
- **AND** the top band SHALL contain the turn order rail with phase, round, force groups, morale, and the primary phase advance control
- **AND** the bottom dock SHALL contain active-unit actions and command confirmation controls
- **AND** the left tray SHALL hold the map tools corner at the map's top-left, with battle navigation and the collapsible battle log
- **AND** map view, layer, and camera controls SHALL stay on the map toolbar
- **AND** the right tray SHALL contain selected unit and target inspectors
- **AND** the minimap cluster SHALL be reachable without covering the active unit token

#### Scenario: History preserves the map layers
- **GIVEN** the player has enabled one or more independent map layers
- **WHEN** the player opens the battle history and then dismisses it
- **THEN** focus SHALL return to Battle menu when the history icon is folded away, or to the history icon while it is visible
- **AND** the enabled layers SHALL stay unchanged

#### Scenario: Combat facts have one primary home
- **GIVEN** phase, active unit, target state, heat, weapons, event history, and map layers are all available
- **WHEN** the shell renders
- **THEN** each fact SHALL have exactly one primary slot owner
- **AND** secondary surfaces MAY show a summary only if they deep-link or focus the primary owner

### Requirement: Phase Progression Controls

The tactical map interface SHALL provide phase progression controls that distinguish legal advance, optional skip, and blocked advance. A phase progression control SHALL be present and operable in every game phase — including Initiative — on every interactive play surface, single-player included.

#### Scenario: End phase button is blocked with reasons
- **GIVEN** required actions remain
- **WHEN** the player hovers or activates End Phase
- **THEN** the UI SHALL list unresolved blockers
- **AND** the player SHALL be able to focus the first blocker from that list

#### Scenario: Optional skip remains explicit
- **GIVEN** an attack is optional for the active unit
- **WHEN** the player chooses to skip
- **THEN** the UI SHALL confirm the skip state for that unit
- **AND** the phase rail SHALL mark the unit as skipped rather than silently removing it

#### Scenario: Initiative phase offers a begin-round control on the single-player surface
- **GIVEN** an interactive session whose engine phase is Initiative on the single-player tactical surface
- **WHEN** the tactical surface renders
- **THEN** a phase progression control SHALL be visible and enabled that rolls initiative and advances the engine session to the Movement phase
- **AND** activating it SHALL advance the live engine session (not only the displayed phase)

#### Scenario: Out-of-phase map interaction is prevented or explained
- **GIVEN** the engine session is in a phase where a map intent (movement or attack declaration) is illegal
- **WHEN** the player interacts with the map
- **THEN** the surface SHALL either not offer that intent's affordances (no reachability overlay or path prompt) or reject the interaction with a visible message naming the current phase and the control that advances it
- **AND** the interaction SHALL NOT surface an uncaught engine error

#### Scenario: Turn rail hosts the single primary advance action
- **GIVEN** an interactive phase on the tactical command shell
- **WHEN** the shell renders
- **THEN** the turn order rail SHALL show one primary phase advance button with its keyboard hint
- **AND** the action dock SHALL NOT repeat the phase advance action
- **AND** pressing the hint key while focus is on the page body or the map SHALL activate the same button
- **AND** the hint key SHALL do nothing while a dialog is open or the control is disabled
- **AND** a disabled advance button SHALL expose its reason to assistive technology
- **AND** once every required action is resolved, one press SHALL advance without asking for confirmation

#### Scenario: The rail and the dock agree on readiness
- **GIVEN** it is the player's turn in the Movement, Weapon Attack or Physical Attack phase
- **WHEN** the activation queue has no pending units
- **THEN** the rail SHALL label each committed unit `Moved` in Movement and `Done` in the attack phases
- **AND** the dock instruction SHALL read `All units have moved. End the phase to continue.` in Movement and `All units have acted. End the phase to continue.` in the attack phases, without asking for a unit
- **AND** while units are pending, or the pending count is unknown, the dock SHALL ask the player to select a unit and the rail SHALL label each waiting unit `Pending`
- **AND** off the player's turn the dock SHALL read `Waiting for your turn.`
- **AND** outside activation phases the rail SHALL label live units `Standby`
- **AND** a hidden unit that left the queue without acting SHALL read `Pending`, so fog does not reveal its exit

### Requirement: Unit Token Facing Indicator Binding

Every unit token on the tactical map SHALL render a facing arrow that
matches the unit's current `Facing` value and SHALL update whenever the
session emits a `facing_changed` event. In the `tabletop` view the
arrow SHALL follow the projected heading of that facing at the current
camera heading.

**Priority**: High

#### Scenario: Facing arrow matches unit state

- **GIVEN** a unit with `facing = Facing.NorthEast`
- **WHEN** the token renders in top-down mode
- **THEN** the arrow SHALL point Northeast (60°)

#### Scenario: Facing arrow reacts to facing_changed

- **GIVEN** the session emits `facing_changed` setting a unit's facing to
  `Facing.South`
- **WHEN** the token re-renders in top-down mode
- **THEN** the arrow SHALL point downward (180°)

#### Scenario: Destroyed units retain last facing

- **GIVEN** a unit transitions to destroyed
- **WHEN** the token re-renders
- **THEN** the facing arrow SHALL continue to point to the last recorded
  facing
- **AND** the token SHALL display its destroyed visual treatment (gray +
  red X)

#### Scenario: Tabletop heading follows the projected facing

- **GIVEN** the map is in `tabletop` at camera heading step `n`
- **AND** a unit the viewer can see has facing `f`
- **WHEN** the token renders
- **THEN** the miniature body, the base wedge, and the identity tag arrow SHALL point along the projected screen angle `tabletopHeadingDegrees(f, n)`
- **AND** that angle SHALL include the camera rotation and the 0.76 depth foreshortening
- **AND** rotating the camera SHALL turn all three marks together

---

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

### Requirement: Facing Picker Overlay

While the movement composer is active, the tactical map interface SHALL
render a facing picker panel over the map for the selected unit. The
picker SHALL anchor at the last waypoint as a Final facing picker, or at
the unit's current hex behind a collapsed Turn in place control when no
waypoint is placed. It SHALL show the composer's current final facing as
its selection. Its six choices, their accessible names and the values it
reports SHALL stay the canonical world facings in every view. Picking a
facing SHALL only feed the composer. What a pick drafts, and its MP cost,
is owned by the Turn in Place Draft requirement in
`tactical-movement-intent`, and only Lock-In commits it.

**Priority**: High

#### Scenario: The picker follows the composition's anchor

- **GIVEN** the composer is active for the selected unit
- **WHEN** no waypoint is placed
- **THEN** the picker SHALL anchor at the unit's hex behind a collapsed `Turn in place` control that exposes `aria-expanded="false"`
- **AND** opening the control SHALL reveal the six choices
- **AND** once a waypoint is placed the picker SHALL anchor at the last waypoint under a `Final facing` heading with the six choices shown
- **AND** popping the only waypoint SHALL return the picker to the unit's hex as `Turn in place`

#### Scenario: The selection follows the composer

- **GIVEN** the picker is visible
- **WHEN** the player picks South
- **THEN** the composer SHALL receive `Facing.South`
- **AND** the picker SHALL show the composer's resulting final facing and its compass name
- **AND** when the composer resets the final facing to a new path end the picker SHALL show that facing without a stale pick

#### Scenario: Tabletop shows a projected dial

- **GIVEN** the map is in `tabletop` at camera heading step `n`
- **WHEN** the picker shows its choices
- **THEN** it SHALL render a dial on which each facing `f` sits and points at the screen angle `tabletopHeadingDegrees(f, n)`
- **AND** a centre mark SHALL point along the selected facing's screen angle
- **AND** each choice SHALL keep its world compass name from North to Northwest
- **AND** outside `tabletop` the picker SHALL show the 3×3 compass grid

#### Scenario: The picker stays clear of map controls

- **GIVEN** the picker is visible
- **WHEN** the map renders at phone or desktop width
- **THEN** the panel SHALL sit bottom-right, above the phone camera row and left of the desktop camera controls and tray
- **AND** dial choices SHALL be at least 44 CSS pixels on coarse pointers

#### Scenario: The picker leaves with the composer

- **GIVEN** the movement composer is not active
- **WHEN** the map renders
- **THEN** no facing picker panel SHALL render

### Requirement: Firing Arc Shading Overlay

The tactical map interface SHALL render firing-arc shading for the
selected unit's front, side, and rear arcs.

#### Scenario: Arc colors by classification

- **GIVEN** a friendly unit is selected
- **WHEN** the arc overlay renders
- **THEN** front-arc hexes SHALL shade green at ~25% alpha
- **AND** left/right side hexes SHALL shade yellow at ~20% alpha
- **AND** rear-arc hexes SHALL shade red-pink at ~25% alpha

#### Scenario: Arc shading limited to weapon range

- **GIVEN** a unit with maximum weapon range 12 hexes
- **WHEN** the arc overlay renders
- **THEN** only hexes within 12 range SHALL shade
- **AND** hexes beyond range SHALL remain unshaded

#### Scenario: Colorblind shape overlay

- **GIVEN** a colorblind simulation mode
- **WHEN** the arc overlay renders
- **THEN** each arc SHALL include a shape overlay (up-chevron for front,
  dot for side, minus for rear)
- **AND** arcs SHALL remain distinguishable without color

#### Scenario: Arcs hide during animation

- **GIVEN** a movement animation is active
- **WHEN** the overlay would render
- **THEN** arc shading SHALL be suppressed
- **AND** shading resumes after the animation completes

#### Scenario: User hotkey toggles arcs

- **GIVEN** the user presses the arc toggle hotkey (`Shift+A`, see Board Hotkey Ownership in `camera-controls`)
- **WHEN** toggled off
- **THEN** arc shading SHALL hide regardless of selection
- **AND** toggling back on SHALL restore arc rendering

#### Scenario: Tabletop subdues arcs while movement is shown

- **GIVEN** the map is in `tabletop` with Map details off
- **AND** movement range or the movement legend is shown for the selected unit
- **WHEN** the arc overlay renders
- **THEN** it SHALL draw only the directional shapes on each arc's representative hexes, at every zoom
- **AND** it SHALL draw no arc fills and no text badges
- **AND** turning Map details on SHALL restore the full shading

### Requirement: Unit Token Rendering Uses Sprite System

The tactical map interface SHALL render unit tokens via the sprite system, replacing the abstract marker used in the Phase 1 MVP. In the `tabletop` view BattleMech tokens SHALL render a tabletop miniature in place of the flat silhouette.

#### Scenario: Token uses MechSprite component

- **GIVEN** a unit is placed on the hex map in top-down or isometric mode
- **WHEN** the token renders
- **THEN** a `MechSprite` component SHALL render the silhouette
- **AND** an `ArmorPipRing` SHALL render the damage overlay
- **AND** the outer `<g>` element SHALL remain the click target for selection hit-testing

#### Scenario: Tabletop token uses TabletopMech

- **GIVEN** a BattleMech the viewer can see is placed on the hex map in `tabletop`
- **WHEN** the token renders
- **THEN** a `TabletopMech` SHALL render in place of `MechSprite` and the short designation
- **AND** an `ArmorPipRing` SHALL still render the damage overlay
- **AND** the outer `<g>` element SHALL remain the click target for selection hit-testing

#### Scenario: Selection binding preserved

- **GIVEN** a user clicks a token
- **WHEN** the click fires
- **THEN** `useGameplayStore.setSelectedUnitId` SHALL be called with the clicked unit's ID exactly as before the sprite swap

#### Scenario: Side color preserved

- **GIVEN** the Phase 1 MVP applied a side-color tint
- **WHEN** the sprite renders
- **THEN** the same side color SHALL drive the sprite's tint
- **AND** existing accessibility overlays SHALL continue to apply

### Requirement: Render-Only Map Projection Mode

The tactical map interface SHALL support `MapProjectionMode = 'topDown' | 'tabletop' | 'isometric2d' | 'isometricPreview'` as presentation state only.

Live combat on the tactical command shell and the solo battle board SHALL open in `tabletop`. A map surface that passes no projection mode SHALL use `topDown` and MAY opt in to `tabletop` explicitly. The top-down and isometric views SHALL remain reachable from the map view controls.

**Priority**: High

#### Scenario: Live play opens on the Tabletop view

- **GIVEN** a tactical combat session or a solo battle
- **WHEN** the map first renders
- **THEN** the projection layer SHALL expose projection mode `tabletop`
- **AND** unit selection, movement preview, path commit, target selection, LOS, and firing arcs SHALL use axial coordinates from engine state

#### Scenario: Embedded maps keep the top-down default

- **GIVEN** a map surface that does not pass a projection mode
- **WHEN** the map renders
- **THEN** projection mode SHALL be `topDown`

#### Scenario: Top-down remains reachable from Tabletop

- **GIVEN** the map is in `tabletop`
- **WHEN** the player activates the projection toggle
- **THEN** the map SHALL switch to `topDown`
- **AND** activating the Tabletop view button SHALL return the map to `tabletop`

#### Scenario: Tabletop reports the same hex coordinates as top-down

- **GIVEN** the map is in `tabletop` at any camera heading
- **WHEN** the player clicks the visible top of a raised, level, or lowered hex
- **THEN** the map SHALL report the same axial `{q, r}` coordinate it would report in `topDown`
- **AND** the session save/replay format SHALL remain unchanged

#### Scenario: Isometric preview does not alter rules or interactions

- **GIVEN** the map is in `isometricPreview`
- **WHEN** the user clicks a visible hex
- **THEN** the map SHALL report the same axial `{q, r}` coordinate it would report in `topDown`
- **AND** movement, range, cover, heat, LOS, and facing SHALL NOT read screen coordinates
- **AND** the session save/replay format SHALL remain unchanged

#### Scenario: Isometric 2D reports the same hex coordinates as top-down

- **GIVEN** the map is in `isometric2d`
- **WHEN** a hex is clicked
- **THEN** the map SHALL report the same axial `{q, r}` coordinate it would report in `topDown`

### Requirement: Top-Down Terrain And Elevation Readability

Top-down and tabletop tactical map modes SHALL present a clear board-game hex view where terrain type and elevation are easy to reference during movement and combat planning.

Each rendered hex SHALL expose terrain type and elevation. Elevation SHALL be visible as a readable number on or near the hex at playable zoom levels, while terrain visuals and overlays remain distinguishable. The on-hex elevation number SHALL be rendered as a persistent, toggleable badge layer in top-down and tabletop modes, sourced from the same terrain data the tactical projection consumes.

Replay and recovery surfaces SHALL render terrain and elevation from the same event-log terrain seed used by the game session, so saved matches start with the same battlefield information as live play.

#### Scenario: Terrain and elevation hover context exposes projection provenance

- **GIVEN** a player inspects terrain/elevation context from a terrain-only, unreachable, movement-only, combat-only, or combined tactical hover
- **WHEN** the tooltip renders terrain and elevation rows
- **THEN** those rows SHALL expose stable machine-readable primary terrain, feature-level, and elevation attributes
- **AND** those rows SHALL expose the terrain/elevation projection source references and rule references from the shared tactical projection when available
- **AND** combined movement+combat hovers SHALL use the same terrain/elevation context representation as movement-only and combat-only hovers instead of a separate UI-only terrain calculation
- **AND** adding this metadata SHALL NOT change movement reachability, combat legality, LOS classification, terrain generation, terrain labels, elevation labels, or action resolution

#### Scenario: Persistent elevation badges render on non-zero hexes in top-down and tabletop modes

- **GIVEN** the tactical map is in top-down or tabletop mode at a playable zoom level
- **AND** the elevation badge toggle is enabled
- **WHEN** the board renders
- **THEN** every hex with non-zero elevation SHALL display its signed elevation number as an on-hex badge without requiring hover
- **AND** zero-elevation hexes SHALL display no badge
- **AND** the badge value SHALL come from the same hex terrain data the tactical projection consumes
- **AND** in tabletop mode the badge SHALL be horizontally centred on its raised hex at a fixed offset from the hex centre

#### Scenario: Elevation badges hide below the readability zoom threshold

- **GIVEN** elevation badges are enabled in top-down or tabletop mode
- **WHEN** the player zooms out past the zoom level at which badge text would no longer be readable
- **THEN** the badge layer SHALL hide rather than render unreadable text
- **AND** zooming back in past the threshold SHALL restore the badges without re-toggling

#### Scenario: Elevation badge toggle behaves like other overlay toggles

- **GIVEN** the player disables the elevation badge toggle
- **WHEN** the board renders in top-down or tabletop mode
- **THEN** no elevation badges SHALL render
- **AND** elevation SHALL remain available through hover context
- **AND** the toggle state SHALL persist with the same mechanism as the other overlay toggles
- **AND** isometric mode SHALL keep its own elevation presentation regardless of the toggle

#### Scenario: Badges do not obscure tokens or movement cost text

- **GIVEN** a hex renders an elevation badge together with a unit token and movement overlay MP cost text
- **WHEN** the hex renders at a playable zoom level
- **THEN** the unit token and MP cost text SHALL remain unobstructed
- **AND** the badge SHALL keep a fixed anchor position so the board reads consistently across hexes

### Requirement: Isometric Rotation Heading Metadata

The tactical map interface SHALL expose the current camera heading
whenever isometric or tabletop rotation controls are visible. The map SHALL provide a reset
control that restores pan, zoom, and the camera heading to their
canonical defaults without changing axial hex click coordinates.

#### Scenario: Reset view restores canonical isometric heading

**GIVEN** the tactical map is in isometric mode
**AND** the player has rotated the isometric camera away from heading 0
**WHEN** the player activates reset view
**THEN** the projection layer SHALL expose rotation step 0
**AND** the heading metadata SHALL expose 0 degrees
**AND** the projection transform SHALL use the canonical heading
**AND** axial hex clicks SHALL still target the same battlefield coordinates

#### Scenario: Tabletop shares the heading controls

- **GIVEN** the tactical map is in `tabletop`
- **WHEN** the map view controls render
- **THEN** the rotate left and rotate right controls SHALL turn the tabletop camera in 60 degree steps
- **AND** while the map has focus, Q and E in either case SHALL turn it left and right by one step
- **AND** a two-finger twist on the board SHALL turn it by whole steps
- **AND** the heading readout SHALL show a compass needle and expose the label `Tabletop camera heading N degrees` on viewports at least 360 CSS pixels wide
- **AND** reset view SHALL return the tabletop camera to heading 0 and fit the board

#### Scenario: Top-down has no camera heading

- **GIVEN** the tactical map is in `topDown`
- **WHEN** the player presses Q or E with the map focused
- **THEN** the camera heading SHALL stay 0
- **AND** no heading readout SHALL render

### Requirement: Hex Cell Composition

Each hex cell SHALL compose a terrain art layer and an elevation
shading layer beneath the existing interaction polygon. In the `tabletop`
view the cell SHALL compose a raised tabletop tile in place of the flat
art layer.

#### Scenario: Hex cell includes art layer

- **GIVEN** a hex cell renders in top-down or isometric mode
- **WHEN** its layers compose
- **THEN** a `TerrainArtLayer` SHALL render beneath the hex polygon
- **AND** the hex polygon SHALL remain the primary hit target
- **AND** elevation shading SHALL apply to the fill beneath all art

#### Scenario: Tabletop cell uses a raised tile

- **GIVEN** a hex cell renders in `tabletop`
- **WHEN** its layers compose
- **THEN** the whole cell SHALL be offset by the hex's projected lift
- **AND** a `TabletopTile` SHALL render the top, exposed side walls, ground detail, and scenery for that hex
- **AND** the hex polygon SHALL render with a transparent fill and remain the primary hit target

#### Scenario: Overlays still render above terrain

- **GIVEN** a selected hex with movement-cost overlay visible
- **WHEN** the hex renders
- **THEN** terrain art SHALL render beneath the overlay
- **AND** the overlay text SHALL remain legible
- **AND** the unit token layer SHALL still render above everything
