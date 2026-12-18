## ADDED Requirements

### Requirement: Immersive compact combat

Live sequenced skirmishes, solo campaign battles and hosted player seats SHALL use the available viewport on phones, tablets and constrained-height screens. The board SHALL be usable in either orientation with safe-area-aware bordered controls and without mandatory browser fullscreen. Other routes and blocking states SHALL retain their usual navigation.

#### Scenario: Enter and leave battle

- **WHEN** compact combat becomes playable
- **THEN** the map fills the space normally reserved for navigation, the header and the bottom dock
- **AND** the player can reach map tools, help, orders, history, the force roster and an explicit exit
- **AND** leaving through the menu requires confirmation and restores application navigation

#### Scenario: Rotate or inspect during a turn

- **WHEN** a player rotates the device, changes panels or inspects a visible unit
- **THEN** the board, manual camera, command actor and unfinished orders are preserved
- **AND** inspection honors existing visibility rules
- **AND** opening or dismissing a panel issues no order and does not resize the map

#### Scenario: Act from the compact layout

- **WHEN** it is the player's turn
- **THEN** the current step exposes orders or the sole phase advance control
- **AND** the movement cost and checks can be reviewed before lock-in
- **AND** passing, staying in place and locking the phase remain distinct actions
- **AND** confirmation and refusal retain the same meaning as on desktop

#### Scenario: Show or hide site navigation during a desktop battle

- **GIVEN** live desktop combat opens with the board filling the browser window
- **WHEN** the player chooses Show site navigation or Hide site navigation in the Battle menu
- **THEN** the site header appears or disappears while turn order remains available from the centred phase button
- **AND** the same board, actor, draft and commit button stay mounted
- **AND** the Battle menu stays open and the navigation button keeps keyboard focus
- **AND** this session's choice does not enter or leave browser fullscreen

#### Scenario: Resize across the compact breakpoint

- **WHEN** the window crosses between desktop and compact sizes during an unfinished order
- **THEN** one board, one acting unit, one draft and one commit control remain
- **AND** the same mounted map retains its projection, manual camera adjustments and enabled layers
- **AND** the layer rail stays stowed if the player hid it, and Map offers the same controls
- **AND** an open panel keeps its section and inspection never changes the acting unit
- **AND** the draft commits once when the player confirms it

#### Scenario: Draft a phone movement order

- **WHEN** a phone player taps the movement control
- **THEN** the mode buttons show a single right chevron for Walk, paired right chevrons for Run and paired upward chevrons for Jump, each beside its MP allowance
- **AND** the player can plot successive legs and turns and set the final facing against a single budget before committing
- **AND** when the mover is in focus, the selected mode shows the spent and available MP, heat, defense when available and own fire modifier beside the unit name
- **AND** the facing hex opens the turning controls without resetting the mode and the gold checkmark remains a separate confirmation
- **AND** a risky mode carries a warning, and a separate triangle opens the applicable piloting checks with reason, hex and target number when known
- **AND** a safe choice clears the triangle even if a different mode requires a check
- **AND** an ellipsis offers one detail at a time for cost, posture, other actions including Pass, and the map key
- **AND** with no draft the movement control offers Hold position and, while allowed, Pass
- **AND** editing the draft issues no command, and only Lock In, Hold position or Pass ends the activation

#### Scenario: Rotate a manually framed view

- **WHEN** the player turns a panned or zoomed tabletop or isometric map
- **THEN** the ground point at the centre of the view stays centred at the same zoom within the map bounds
- **AND** tabletop accounts for the elevation under the centre while an untouched camera continues to fit the board

#### Scenario: Choose weapons and a target on the board

- **GIVEN** the player controls the current shooter
- **WHEN** its activation starts
- **THEN** the first ready weapon with a possible shot previews eligible visible enemies on the map and in a list ranked by hit probability then distance
- **AND** when none has a shot the first ready weapon remains available for inspection, and an explicit weapon choice takes priority even if blocked
- **AND** a tap on an enemy or its list entry shows the range, roll, probability and applicable modifiers for that weapon and the individual forecasts for available mounts
- **AND** the player can assign one weapon with a tap and submit with Fire, without opening an order panel
- **AND** the player can instead select mounts before aiming and apply the legal selections to a chosen target
- **AND** the add button advances to the next legal unassigned weapon on the same target, skipping blocked or already assigned mounts
- **AND** the target name supports swiping or left and right arrow keys to cycle through the eligible list in either direction
- **AND** switching targets preserves earlier shots and choosing a weapon again can reassign or remove it
- **AND** the projected heat and target groups follow the draft, and undo removes just the most recent assignment
- **AND** selecting every weapon never submits automatically
- **AND** only the acting unit's visible projections may supply a preview and hidden, last-known and destroyed units never appear as choices

#### Scenario: Browse weapons without committing a shot

- **GIVEN** the active shooter has several mounts
- **WHEN** the player taps the wheel or drags up or down on its right-edge control
- **THEN** the visible arc shows up to five distinct weapon choices and highlights the current one
- **AND** rolling through a long list wraps in either direction and skips unavailable mounts
- **AND** a finger moving onto an option can select it without the option moving away
- **AND** the mount details and hit probabilities follow the preview while the assignments and camera stay in place
- **AND** a tap on a choice or release after dragging arms one weapon for a new map or list target and closes the arc
- **AND** the arrow keys, Home and End support browsing and Enter or Space accepts the choice
- **AND** hovering a mount previews it and scrolling over the wheel browses mounts without zooming the map or arming a shot
- **AND** scrolling over the focused target cycles eligible targets in the same order as the arrow keys
- **AND** Escape, lost capture or cancellation restores the previous selection and leaves the volley intact
- **AND** a unit with a single weapon has no empty wheel

#### Scenario: Match a target on the board

- **WHEN** the firing player changes weapons or the eligible list changes order
- **THEN** each still-visible contact keeps the same number across the map, list, focus and assignments during that activation
- **AND** only viewer-visible contacts supply names, numbers and firing probabilities
- **AND** a target tap applies only legal staged choices and preserves unrelated assignments, even on a split volley

#### Scenario: Read the shot calculation at the edge

- **WHEN** a compact player aims at an enemy
- **THEN** symbols identify pilot gunnery, the range modifier, cover, intervening obstruction, the roll needed and expected damage wherever those values are known
- **AND** every named ranged modifier has a distinct symbol, including shooting abilities, target movement, equipment, damage, weather and terrain
- **AND** the values retain their signs and precision, the range brackets read S/M/L and an unfamiliar modifier keeps its accessible name and value
- **AND** icons show weapon damage, heat, ammunition and shutdown risk, with any threshold roll taken from the same volley calculation
- **AND** each symbol has an accessible name and the same symbol appears with its meaning in Battle Screen Help
- **AND** map prices avoid visible figures and names, keep displaced cover marks linked to the cover hex and never use hidden or last-known figures for placement

#### Scenario: Lock the firing arc

- **WHEN** a shooter able to twist chooses left, straight or right
- **THEN** three camera-aligned hexes show the choice and mark the active direction
- **AND** the torso remains fixed relative to the legs when the camera turns
- **AND** a change of twist recalculates eligibility and odds without erasing assigned shots or issuing an attack

#### Scenario: Aim and review a covered shot

- **WHEN** the active local shooter focuses a visible target
- **THEN** the map shows the selected mount's roll using the same primary target and split-fire modifiers as the composer
- **AND** partial cover and target terrain are distinct, a known obstruction may be marked and the open roll appears only when the full modifier list explains the projected number
- **AND** after resolution a near miss means removing the recorded protection would have made that roll succeed
- **AND** a passing roll stopped by cover is distinct from a near miss, and only a matching recorded terrain change can show building damage
- **AND** the selected review shows a readable marker at the visible target or recorded cover without revealing a hidden attacker, target or roll

#### Scenario: Open Help during an order

- **WHEN** Help opens over an unfinished order
- **THEN** keyboard focus remains in Help and battle shortcuts cannot change the order
- **AND** closing Help returns focus to its opener or the persistent menu trigger

### Requirement: Desktop live combat controls

Live sequenced skirmishes, campaign battles and hosted player seats SHALL use the same edge controls on desktop and compact screens. Each session SHALL keep its command owner. Older simultaneous sessions and noninteractive boards retain their existing controls.

#### Scenario: Reach both teams on desktop

- **WHEN** the player activates the round and phase button at the top centre
- **THEN** turn order opens below it with both forces, remaining activations and available morale
- **AND** visibility follows the viewer's board permissions
- **AND** the player can use the keyboard or scroll to reach additional units
- **AND** closing turn order leaves the middle of the board available for play

#### Scenario: Read a large force in turn order

- **WHEN** both forces do not fit in the available panel height
- **THEN** the player SHALL be able to scroll through both forces and reach every visible unit by keyboard
- **AND** the active, acted, unavailable and focused states SHALL be distinguishable without relying on colour alone
- **AND** unit buttons SHALL expose the full name and status that the viewer is allowed to know

#### Scenario: Recover the map after losing Orbit

- **GIVEN** a player is using the Orbit camera with the Map menu closed
- **WHEN** the WebGL context is lost
- **THEN** the playable map SHALL return with a notice that leaves the phase and map controls clear
- **AND** if focus was on a removed Orbit control, the visible Map button SHALL receive it
- **AND** the player SHALL be able to reopen View and turn Orbit off using the keyboard

#### Scenario: Use the desktop edge controls

- **WHEN** desktop combat is playable
- **THEN** the right edge offers Battle menu, Map, Terrain and Targeting
- **AND** the upper left holds available fullscreen, zoom and reset actions and the bottom centre holds the camera rotation pair
- **AND** the lower-left name pill shows the full name when space permits and opens the allied roster with no separate Team button
- **AND** previous and next ally controls sit together, and inspection appears only for a known unit
- **AND** the lower-right corner offers the current action and a single way to decline it, using Hold Fire while the firing wheel is active and empty
- **AND** the phase advance control appears once when applicable and describes any blocked reason

#### Scenario: Draft a desktop movement order

- **WHEN** a desktop player plots a route
- **THEN** Orders offers the movement modes, their budgets and more options for posture, the map key and the cost ledger
- **AND** an affordable choice exposes a single Lock In on the board that remains available while the player changes map tools
- **AND** the selected unit's movement effects remain next to its name and never show another unit's draft
- **AND** an applicable piloting warning opens the forecast checks before the player commits

#### Scenario: Pick a desktop facing by touch or keyboard

- **WHEN** a player opens the hex beside the movement control
- **THEN** two named turn buttons adjust the facing one step at a time without submitting the move
- **AND** the hex and its heading follow the camera projection
- **AND** the arrow keys adjust facing and Escape closes the pair and restores focus to the hex

#### Scenario: Open a desktop panel

- **WHEN** the player opens turn details, unit inspection, the team roster, Orders, a map group or the Battle menu
- **THEN** the requested group replaces the previous group while the map remains usable
- **AND** the Battle menu offers history, Help and the available session actions
- **AND** only local battles that support site navigation offer the navigation toggle
- **AND** while a panel is open the phase advance hotkey is withdrawn
- **AND** Close or Escape dismisses the panel without issuing an order or remounting the board

#### Scenario: Choose a unit from the desktop roster

- **WHEN** the player chooses a unit in the turn rail roster
- **THEN** a focusable ally receives camera focus without becoming the actor
- **AND** during weapon attack an enemy is selected as a target as before
- **AND** any other unit opens inspection under existing visibility rules

### Requirement: Battle overlays keep the full map

Live player battles SHALL open Map, the Battle menu, turn order or turn details, Orders, order review, unit information and the team list as floating overlays above the map in compact and desktop layouts and in portrait and landscape. Opening, scrolling or closing an overlay SHALL NOT take a row or column from the battlefield or change its size.

#### Scenario: Open an overlay over the full map

- **WHEN** the player opens one of these overlays
- **THEN** the map keeps the same mounted board, size, position and camera as before it opened
- **AND** the overlay is compact, sized to its content and anchored to the edge near the control that opened it
- **AND** HUD controls outside the overlay keep their positions and remain mounted
- **AND** only one such overlay is open at a time

#### Scenario: Open an overlay on a short screen

- **GIVEN** the overlay content is taller than the space available in its corner
- **WHEN** the overlay opens
- **THEN** the overlay stays within the viewport and its content scrolls inside it
- **AND** the map does not shrink, scroll or move to make room

#### Scenario: Shared map and draft across breakpoints

- **WHEN** the window crosses between compact and desktop sizes while an overlay or an unfinished order is open
- **THEN** one live map and one draft remain and neither is reset by the change
- **AND** the same edge controls remain available and the open group follows the new orientation

#### Scenario: History stays separate

- **WHEN** the player opens battle history
- **THEN** it opens as its own searchable modal rather than as a battle overlay
- **AND** closing it returns to the unchanged map

### Requirement: Live battle board presentation

Live player battles in compact and desktop layouts SHALL host the board edge to edge with small translucent control groups. Information and exceptional orders SHALL sit behind a menu or panel, while the active order and every warning SHALL stay visible on the board.

#### Scenario: Board fills the battle frame

- **WHEN** live combat renders in either layout
- **THEN** the board extends to every edge of the battle frame and floating controls respect safe-area insets
- **AND** map tools, the acting unit and menus appear as small translucent groups over the board edges
- **AND** the camera fit treats those groups as obstacles

#### Scenario: Choose a map tool group

- **WHEN** a live player battle opens
- **THEN** the right edge offers the Battle menu, Map, Terrain and Targeting
- **AND** each group opens down the right edge in portrait or to the left in landscape, a second tap folds it away, and tapping another group switches directly to it
- **AND** Map includes projections and the minimap, Terrain includes extra movement cost, elevation and cover, and Targeting includes arcs, sight and any available objectives or sensors
- **AND** available fullscreen, zoom and reset controls stay at the upper left with board rotation at the bottom centre
- **AND** several layers can stay active when the group closes
- **AND** the controls have accessible names and report their pressed or expanded state without visible menu labels
- **AND** group changes leave the map and camera in place and tool choices change only the requested setting
- **AND** a wide map may pin the layer rail from Terrain and stow it again without changing the enabled layers

#### Scenario: Opening the minimap keeps the current view

- **GIVEN** the tabletop fits both units with a name above each one
- **WHEN** the player turns on the minimap in a narrow window
- **THEN** the camera SHALL keep its current zoom and position
- **AND** the names SHALL move clear of the visible minimap when space permits
- **AND** when the minimap is hidden or yields to the controls, that space SHALL become available to names again

#### Scenario: Information and exceptional orders stay behind a menu

- **WHEN** the player needs unit details, the map key, the cost ledger, posture or another exceptional order, or concede
- **THEN** it is reachable from the battle menu, Orders or inspection
- **AND** it does not occupy the board until opened

#### Scenario: Active actions and warnings stay on the board

- **WHEN** the player has an active order or the game raises a warning, refusal or required check
- **THEN** the order controls and commit stay on the board
- **AND** the board shows refusals and marks applicable checks, with their details available directly from the warning

#### Scenario: Play a solo campaign battle

- **WHEN** a commander enters a sequenced campaign battle
- **THEN** the same map, edge menus, movement, facing, targeting, firing and review controls appear as in a skirmish
- **AND** the Battle menu gives access to campaign rules, Return to campaign, Finish with AI and Concede
- **AND** after a reload the commander resumes from the accepted campaign state

#### Scenario: Send a composed order to the authority

- **GIVEN** the player's campaign or hosted seat owns an activation
- **WHEN** the player plots movement, browses weapons, changes torso direction or assigns targets
- **THEN** the draft remains local until the player submits it
- **AND** a submitted move carries the chosen path and facing
- **AND** Fire sends one volley containing the selected mounts, modes, torso direction and target assignments
- **AND** the authority validates the actor and order and accepts the whole change or rejects it without a partial twist or volley
- **AND** a refusal or pause preserves the draft for the same activation and a changed actor never inherits it

#### Scenario: Live hosted room

- **WHEN** the hosted board is ready
- **THEN** it fills the available window with the status, menu, history and active order on its edges
- **AND** the viewer sees only orders their seat may use and only delivered events, visible contacts and their own verified weapon and movement data inform previews
- **AND** the initial camera frames known units and reachable destinations clear of the controls
- **AND** changing activations preserves a manually adjusted camera until Reset
- **AND** after a manual pan, resizing the window or changing the order controls updates the areas that labels avoid without moving the camera

#### Scenario: Review the last shots after a hosted battle

- **WHEN** a shot or a concession ends a hosted battle while the room remains open
- **THEN** both player seats SHALL retain the same board, edge tools, history and Match details
- **AND** the status SHALL show the outcome without asking for another order or counting pending units
- **AND** neither seat SHALL offer Pass, Fire, Eject, Concede or phase advancement
- **AND** each seat SHALL be able to review the final turn's delivered shots independently

#### Scenario: Distinguish a known empty loadout from missing data

- **WHEN** the battle receives a unit's authorized weapon roster
- **THEN** an explicitly empty roster SHALL represent an unarmed unit
- **AND** if the roster is unavailable, the interface SHALL NOT infer equipment or offer an attack with unspecified weapons

#### Scenario: Keep map equipment scoped to the seat across layouts

- **WHEN** a server battle displays the shared or fallback board, even with fog disabled
- **THEN** only verified profiles for the current side SHALL inform its weapon and movement choices
- **AND** a hosted seat SHALL use procedural pieces for both forces, regardless of which controls are mounted
- **AND** campaign models SHALL use equipment and personal appearance choices only for the viewer's own adapted units
- **AND** changing seats SHALL revoke the previous seat's profiles before the next board renders

#### Scenario: Watch a hosted battle

- **WHEN** a spectator joins a match
- **THEN** the same board fills the viewport and exposes map tools, public history and the exit
- **AND** the spectator has no move forecast, targeting, order or GM controls, even if their identity matches a seat
- **AND** the stage describes the acting side without directing the spectator to act

#### Scenario: Server pauses an open battle

- **WHEN** the server pauses a hosted match while history or the battle menu is open
- **THEN** the panel closes and the pause message takes precedence over the controls
- **AND** focus moves to the pause notice, outside the inert map, and the hub link remains available there
- **AND** a resumed match starts with the panel closed and focuses the battle menu button unless the player moved focus elsewhere

### Requirement: Live battle history behind an icon

Live battle screens SHALL place the battle history behind a single icon button. Opening it SHALL show a large scrolling, searchable history.

#### Scenario: Open and search history

- **WHEN** the player activates the history icon on a live battle screen
- **THEN** a large scrolling history opens with its search box focused
- **AND** typing finds matching entries throughout the available history and brings the active match into view
- **AND** the drawer highlights matching text while keeping surrounding entries readable
- **AND** a hosted match uses only the delivered events for weapon names and binds each weapon to its declaring unit
- **AND** when the newest entry leaves the viewport the player can jump back to it
- **AND** no docked or collapsed history strip is shown on the live screen

#### Scenario: Escape clears, then closes

- **GIVEN** the history is open with a search query
- **WHEN** the player presses Escape
- **THEN** the query clears and the history stays open
- **AND** a second Escape closes the history and returns focus to the visible Battle menu opener or the spectator's history icon
- **AND** neither action issues an order

### Requirement: Camera focus is independent of orders

The compact and desktop tabletops SHALL offer a camera action on friendly map name plates. The lower-left Mech name SHALL open the ally roster at every size. No separate Team control is needed. No camera action may select a different command actor, change an order, spend movement points or advance the turn.

#### Scenario: Focus a moving unit

- **WHEN** a player taps the active friendly map label or activates it by keyboard
- **THEN** the camera frames the origin and reachable movement destinations using the current board heading
- **AND** the camera accounts for the visible corner and edge controls when fitting the destinations
- **AND** visible allied units adjacent to the moving unit stay clear of those controls without being added to the framed destinations
- **AND** visible name plates and cost indicators leave every legal destination centre available for movement input
- **AND** the same control returns to the battlefield overview

#### Scenario: Look at a different teammate while drafting

- **GIVEN** the player has a movement or attack draft
- **WHEN** they open the roster from the name pill and choose another friendly unit
- **THEN** the list closes, the camera frames that ally, and the acting unit and draft remain unchanged
- **AND** the camera uses only the chosen teammate's own position
- **AND** enemies, concealed units, destroyed units and carried passengers do not appear as destinations
- **AND** Escape dismisses the list and returns focus to its trigger

#### Scenario: Recover a refused order

- **WHEN** the engine refuses an editable volley
- **THEN** the player sees a reason and can correct and retry the same order
- **AND** the refused action adds no declaration or lock

### Requirement: Weapon forecasts on the board

The battle SHALL show the focused weapon's forecast at the edge of the map. The attack composer SHALL use the same attacker, target and weapon state builders and guided-fire context as the engine. Choosing a weapon or target SHALL NOT open a dialog or submit an attack.

#### Scenario: Inspect a shot before firing

- **WHEN** the shooter aims an available mount at a visible enemy
- **THEN** the roll, hit chance, expected damage and signed modifiers match the current shot
- **AND** changing mounts updates those values without losing earlier assignments
- **AND** Fire is the only action that submits the volley

#### Scenario: Preserve the full calculation

- **GIVEN** a shooter with pilot wounds, sensor or actuator damage and a relevant ability aiming at a target in partial cover
- **WHEN** the player inspects the shot
- **THEN** all applicable modifiers contribute to the displayed roll and the engine uses the same roll for that declaration
- **AND** a semi-guided shot against a moving TAG-designated target accounts for designation and electronic interference using the same rules as resolution

### Requirement: Inline physical attack preview

The local Orders panel SHALL show the selected physical attack's forecast underneath the row. The forecast SHALL come from the same option that supplies the declaration and SHALL NOT take over the board.

#### Scenario: Review and dismiss a physical attack

- **WHEN** the player selects an attack name or stages an attack with a shortcut
- **THEN** the row shows its roll, hit chance, piloting and other modifiers, damage and applicable risks to the attacker
- **AND** a blocked attack explains why it cannot be declared
- **AND** Escape closes the preview and returns focus to the row without sending an order

#### Scenario: Declare once and handle a refusal

- **WHEN** the player chooses Declare on an eligible row
- **THEN** the order is submitted once, unless a grip choice is still required
- **AND** a Zweihander choice appears inline before submission
- **AND** a refusal leaves the draft editable and the player can dismiss it and try again

## MODIFIED Requirements

### Requirement: Effect Overlays

The system SHALL provide independent overlays for calculated terrain effects and sight. They SHALL use the existing terrain, visibility and combat rules without changing the order or revealing hidden units.

#### Scenario: Display only extra terrain costs

- **WHEN** the movement cost layer is on
- **THEN** ordinary ground SHALL have no terrain price marker and a more expensive tile SHALL show only its extra MP above normal
- **AND** each marker's band, color and accessible total SHALL use the same terrain entry cost
- **AND** the route price SHALL still count the full movement cost and any turns

#### Scenario: Show elevation relative to the acting unit

- **GIVEN** the player is planning a route with the elevation layer on
- **WHEN** elevation labels are visible
- **THEN** the map SHALL show signed height differences from the unit's current hex and omit level ground
- **AND** adding a waypoint SHALL NOT move that reference height

#### Scenario: Distinguish degrees of cover

- **WHEN** the player enables cover
- **THEN** partial cover SHALL trace the three complete lower edges from corner to corner at every heading, and full cover SHALL trace all six edges
- **AND** outlines SHALL follow the lifted tile, leave its interior unfilled and ignore pointer input
- **AND** uncovered tiles SHALL remain unchanged and no shield badge SHALL cover the tile

#### Scenario: Preview sight during movement

- **GIVEN** a visible friendly mover on a tactical map
- **WHEN** the player enables line of sight during movement
- **THEN** the map SHALL show clear sight as a yellow area, partial sight as dotted yellow and blocked ground without a sight tint, with no target tap required
- **AND** the origin SHALL follow the last accepted waypoint or fall back to the mover's current position
- **AND** the area SHALL use only viewer-known occupancy, follow the projected terrain, ignore pointer input and respect reduced motion during its brief outward reveal
- **AND** enabling firing arcs as well SHALL outline the forward arc in cyan and turning in place SHALL change that arc without moving the sight origin
- **AND** the sight area SHALL NOT imply weapon range, firing eligibility or a hit probability
- **AND** during shooting the player SHALL still be able to trace sight to an individual hex

### Requirement: Tactical Map Lenses

The tactical map interface SHALL provide an independent icon toggle for each map layer instead of one-at-a-time lens presets. Toggles SHALL combine freely, SHALL control only display and SHALL NOT change rules, orders or the turn. The interface SHALL NOT offer a lens intensity control.

#### Scenario: Combine layer toggles

- **GIVEN** a tactical map is shown
- **WHEN** the player turns on movement cost and line of sight, then turns on cover
- **THEN** all three layers SHALL be visible together
- **AND** turning one off SHALL hide only that layer
- **AND** each toggle SHALL show an icon, use its short player-facing name for accessibility, describe what it displays and report its pressed state

#### Scenario: Conditional Objectives and Sensors toggles

- **GIVEN** the board has objective markers or sensor content
- **WHEN** the layer toggles render
- **THEN** an Objectives toggle SHALL appear only when objectives exist and a Sensors toggle only when sensor content exists
- **AND** they SHALL combine with the other toggles in the same way

#### Scenario: Toggles visible on wide maps

- **WHEN** a wide map renders with its layer rail enabled
- **THEN** the layer toggles SHALL be visible in the map control group without opening a flyout or panel

#### Scenario: Toggles in compact combat

- **WHEN** a live player battle renders
- **THEN** the layer toggles SHALL be available in the Terrain and Targeting groups along the right edge

#### Scenario: Presets and intensity are retired

- **WHEN** any tactical map renders
- **THEN** no Movement, Attack, Intel, Terrain, Objective or Survival preset control and no intensity slider SHALL be offered
- **AND** fog-of-war visibility states SHALL keep their distinct styling without an Intel preset

## REMOVED Requirements

### Requirement: To-Hit Forecast Modal

**Reason**: The weapon wheel and shot statistics provide the forecast on the battlefield.
**Migration**: Use the focused mount and target to inspect the shot, then choose Fire to submit.

### Requirement: Physical Attack Forecast Modal Variant

**Reason**: Players can now inspect a physical attack inside Orders.
**Migration**: Use the row label to preview an option and Declare to submit it.
