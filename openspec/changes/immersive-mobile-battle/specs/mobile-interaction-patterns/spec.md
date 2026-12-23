## MODIFIED Requirements

### Requirement: Tactical HUD Responsive Slot Reallocation

The mobile interaction system SHALL define how tactical shell slots reallocate across desktop, tablet, phone, ultrawide, and constrained-height viewports.

#### Scenario: Desktop shows persistent border UI

- **GIVEN** the viewport is at least the desktop breakpoint and has sufficient height
- **AND** the session uses the standard tactical shell outside a live player battle or full-window hosted room
- **WHEN** tactical combat renders
- **THEN** top status, side trays, bottom action dock, minimap cluster, and map SHALL be simultaneously available
- **AND** the map SHALL remain the largest single region

#### Scenario: Desktop live combat uses board edges

- **GIVEN** the viewport is at least the desktop breakpoint and has sufficient height
- **AND** the player is in a sequenced skirmish, solo campaign battle or hosted match
- **WHEN** combat renders
- **THEN** the map SHALL fill the available battle frame with the round and phase button centred at the top
- **AND** the phase button SHALL open turn order for both forces, with remaining activations and available morale
- **AND** the Battle menu, Map, Terrain and Targeting SHALL share the right edge, with history inside the Battle menu
- **AND** the upper-left camera controls and bottom-centre rotation pair SHALL leave the map centre open
- **AND** the name pill SHALL open the allied roster, with adjacent ally controls when more than one ally is available
- **AND** players SHALL be able to browse weapons by scrolling or hovering and pick a mount with a click, Enter or Space
- **AND** the movement controls, firing controls and phase advance SHALL appear in their respective phases, each with one commit action
- **AND** the wide screen SHALL keep Pass reachable for movement, melee and any shooting activation without a weapon wheel
- **AND** an empty weapon wheel SHALL offer Hold Fire as the only way to pass, replacing it with Undo while shots are assigned
- **AND** the Battle menu SHALL expose only actions available to the session and the viewer

#### Scenario: Phone map tools choose one group

- **GIVEN** the player is in compact tactical combat in portrait or landscape
- **WHEN** the player taps a right-edge group for the Battle menu, Map, Terrain or Targeting
- **THEN** only that group's icons SHALL open, downward along the right edge in portrait and to the left of the opener in landscape
- **AND** the round and stage SHALL remain centred at the top, with available fullscreen, zoom and reset controls at the upper left and the board rotation pair at the bottom centre
- **AND** the player SHALL be able to toggle multiple layers and tap the opener again to fold the controls away without changing the layers
- **AND** the map SHALL keep its size and position
- **AND** each choice SHALL have an accessible name and remain reachable by touch and keyboard

#### Scenario: Phone movement stays beside the movement control

- **GIVEN** the player drafts movement in compact tactical combat
- **WHEN** the player opens movement
- **THEN** available modes SHALL open up the right edge in portrait and across the lower edge in landscape, with chevrons and MP allowances
- **AND** a tap, drag and release or keyboard choice SHALL select a mode, while a cancelled drag SHALL preserve the earlier choice
- **AND** the facing hex SHALL match the projected heading and open the turn buttons in the same direction as the mode choices
- **AND** the ellipsis SHALL offer cost, posture, other commands and the map key one at a time
- **AND** the acting unit's selected forecast SHALL appear at the lower left while the separate confirmation checkmark stays at the lower right
- **AND** another focused ally SHALL show only its own known movement effects
- **AND** a warning triangle SHALL expose the relevant piloting checks separately from confirmation
- **AND** with no draft Hold position and, when allowed, Pass SHALL take Lock In's place

#### Scenario: Preserve the map when the available space changes

- **WHEN** a live player battle changes between desktop and compact sizes
- **THEN** the same board SHALL retain the player's rotation, layer choices and the preference for stowing the layer buttons
- **AND** an open group SHALL remain available after rotation with the same selection and actor
- **AND** the current order SHALL remain available exactly once
- **AND** the compact stage button SHALL open the roster with both teams

#### Scenario: Phone turn order and allied camera shortcuts

- **WHEN** the player taps the stage button
- **THEN** the units SHALL form one narrow column below it without repeating the round, stage or instructions
- **AND** on short landscape screens that column SHALL sit beside the left camera controls to keep the centre hex clear
- **AND** the two forces SHALL have distinct shapes and names available to assistive technology
- **AND** the player SHALL be able to tap any of four units and see both morale meters on a 720 by 320 screen without scrolling
- **AND** a longer list SHALL scroll to reach all units
- **AND** the lower-left name pill SHALL open the ally roster with a target at least 44 CSS pixels wide and high and no separate Team button
- **AND** when cycling is available in portrait, the left and right ally arrows SHALL sit directly beside one another below the name
- **AND** in portrait the name pill SHALL accommodate Thunderbolt and BattleMaster on one line with space inside both ends, with movement effects rising up the left edge
- **AND** in landscape the arrows SHALL stay together beside the name
- **AND** cycling or swiping between visible allies SHALL preserve the acting unit, draft and selected movement mode
- **AND** the team list SHALL offer Record for the acting unit when visible to the player
- **AND** activating the opener again or pressing Escape SHALL dismiss the list without changing the order

#### Scenario: Shoot directly from the phone map

- **WHEN** the player has a firing activation
- **THEN** the map SHALL retain the full viewport with choices on its edges and no required shooting popup
- **AND** a middle-right grip SHALL reveal an arc of single-line weapon choices with mount locations and available hit chances, leaving the map interactive
- **AND** the player SHALL be able to tap, drag or use the keyboard to reach mounts beyond the visible arc
- **AND** opening the wheel or cancelling a drag SHALL keep the grip under the same touch point, ready for another gesture without panning the map
- **AND** the left edge SHALL show short numbered target choices with odds or the focused shot calculation, with overflow scrolling within that edge
- **AND** the grip and primary actions SHALL retain 44 CSS pixel touch areas and individual dense choices SHALL have separate touch areas at least 24 CSS pixels high
- **AND** firing controls SHALL leave any displayed map names readable. When neither the name nor an abbreviation fits, the direction mark SHALL retain the unit's accessible name
- **AND** the three torso directions, Fire and undo or Hold Fire SHALL remain reachable in portrait and landscape
- **AND** once every unit has acted, one press on the primary action SHALL advance the phase without a further confirmation
- **AND** after resolution the player SHALL be able to review each visible shot at the edge and step through shots using paired buttons without a dialog

#### Scenario: Phone uses one floating battle overlay at a time

- **GIVEN** the player is in compact tactical combat in portrait or landscape
- **WHEN** the player opens Map, the Battle menu, turn order, Orders, order review, unit information or the team list
- **THEN** the surface SHALL open as a single compact overlay sized to its content and anchored to the edge near the control that opened it
- **AND** the overlay SHALL float above the map without taking a row or column from it, so the map keeps the same size and position
- **AND** content taller than the available height SHALL scroll inside the overlay
- **AND** HUD controls outside the overlay SHALL keep their positions
- **AND** a second surface SHALL replace the first
- **AND** keyboard focus SHALL move into the visible surface and return to its opener on Escape
- **AND** the exposed map SHALL remain playable

#### Scenario: Read history on a phone

- **WHEN** the player opens battle history
- **THEN** history SHALL open as a separate searchable modal that uses the full available reading area on narrow phones
- **AND** history SHALL NOT be merged into the floating battle overlays
- **AND** dismissing it SHALL restore the unchanged board with the current draft intact

#### Scenario: Constrained height collapses nonessential chrome

- **GIVEN** viewport height is constrained below the tactical minimum height
- **WHEN** combat renders
- **THEN** noncritical top-band details SHALL collapse into a compact status menu
- **AND** active phase, active unit, and primary action affordance SHALL remain visible
