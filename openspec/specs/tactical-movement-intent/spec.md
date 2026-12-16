# tactical-movement-intent Specification

## Purpose
Specify the intent-first Movement phase flow on the tactical HUD: the player composes the turn as intent items (posture actions plus at most one waypointed locomotion path) on a single authoritative surface, sees rules-derived MP/heat costs and budget affordability live, and commits the whole sequence atomically with an explicit Lock-In. Movement rules (`movement-system`) are consumed verbatim - this capability owns the composition UX, not the math.
## Requirements
### Requirement: Movement Intent Composition

During the Movement phase, the tactical HUD SHALL provide a Movement Intent Composer for the active player-side unit in which the player composes the turn as Intent Items — zero or more Posture Actions plus at most one Locomotion Path — before any movement mode is selected. Every Intent Item SHALL carry an MP cost derived from `movement-system` requirements (no UI-local cost formulas).

#### Scenario: Composing posture and locomotion before any mode choice

- **GIVEN** a prone unit with Walk 4 / Run 6 budgets is active in the Movement phase
- **WHEN** the player adds a Stand Up posture action and then places a waypoint 3 hexes away
- **THEN** both Intent Items SHALL appear in the composition with their MP costs
- **AND** no movement mode SHALL be selected or required at this point

#### Scenario: Costs come from movement-system rules

- **WHEN** any Intent Item is added to the composition
- **THEN** its MP cost SHALL equal the cost defined by `movement-system` (posture costs, terrain-adjusted hex entry costs, facing-change costs)

### Requirement: Posture Action Palette

The composer SHALL present a palette of the Posture Actions legal for the unit's current state (Stand Up, Careful Stand, Go Prone, Hull Down, Evade where legal), each labeled with its MP cost and its keyboard shortcut. Palette items that Live Intersection marks unaffordable SHALL be disabled with a non-color-only disabled encoding. While the composer is active, U (Stand Up), C (Careful Stand), H (Hull Down), P (Go Prone) and V (Evade) SHALL add the bound posture once per press, matched in either letter case, and only when that posture is offered and enabled. One shortcut owner SHALL supply these keys to the composer listener, the palette, the dock's Evade command and the hotkey help overlay (the Hotkey Help Overlay requirement in `camera-controls`), and the posture keys SHALL stay disjoint from the board's camera and overlay keys.

#### Scenario: Illegal and unaffordable posture actions are gated

- **GIVEN** a standing unit whose composed intent already consumes all but 1 MP of its best budget
- **WHEN** the palette renders
- **THEN** posture actions illegal for a standing unit (Stand Up, Careful Stand) SHALL NOT be offered
- **AND** legal actions costing more than 1 MP SHALL render disabled with both a dimmed style and a disabled glyph or text

#### Scenario: A posture shortcut adds one offered posture

- **GIVEN** the composer is active for a prone unit that can afford Stand Up
- **WHEN** the player presses `U` or `u`
- **THEN** one Stand Up item SHALL be added to the composition
- **AND** a key bound to a posture that is not offered, or is disabled, SHALL change nothing

#### Scenario: Posture shortcuts yield to other key owners

- **GIVEN** the composer is active
- **WHEN** a posture key arrives with Ctrl, Cmd or Alt held, as an auto-repeat from a held key, from a form field, while a modal dialog is open, or after another handler has claimed the event
- **THEN** the composition SHALL NOT change

#### Scenario: Board keys never edit the composition

- **GIVEN** the composer is active
- **WHEN** the player presses `W`, `A`, `S`, `D`, `Q`, `E`, `M` or `L` in either case
- **THEN** no posture SHALL be added, because those keys belong to the camera and overlay controls

### Requirement: Waypointed Locomotion Path

The Locomotion Path SHALL be an ordered sequence of player-placed Waypoints. The system SHALL auto-route the cheapest legal path between consecutive anchors (unit position → waypoint 1 → … → final waypoint) using the existing pathfinder, accruing terrain-adjusted MP per hex entered and facing-change MP at each Pivot Point where travel direction changes. Removing the most recent waypoint SHALL restore the prior composition state exactly. While the composer is active it SHALL own every map hex click: a click that does not edit the composition, such as a click on the unit's own hex or on a hex no remaining budget can reach, SHALL change nothing and SHALL NOT reach any other movement, turn or commit path. Backspace SHALL pop the last waypoint once per press and SHALL yield to other key owners as the posture shortcuts do.

After the first waypoint, the placeable hexes and the hover preview SHALL come from a follow-on envelope: for each route-checked affordable mode (only the locked mode once one is locked), the next leg SHALL be routed from the last waypoint at the facing the composed path arrives with, as a later step of the move rather than its first, against that mode's MP left after the draft. The click that appends the next leg drops a final-facing turn picked at the last waypoint, so the envelope, the hover preview, click routing and the route-checked modes they use SHALL plan the next leg from the draft without that turn: the turn SHALL NOT shorten a mode's reach, SHALL NOT be charged in an offered or previewed MP, and SHALL NOT keep out a mode that only the turn puts over budget. Until that click the draft and its Cost Ledger SHALL keep the turn, and planning SHALL NOT change the draft or its locked mode. Each offered hex SHALL carry the draft's cumulative MP under that mode, and that MP SHALL equal the hover preview's cumulative MP for the mode a click routes and the ledger total under that mode after the click appends the leg. The last waypoint SHALL NOT be offered, because clicking it pops. Jump SHALL NOT extend the draft for a unit that is prone, hull-down or has just stood. Each offered hex SHALL carry at most one option per mode, and hovering it SHALL NOT add, drop or replace an option. Once a waypoint is placed, hover SHALL NOT show reach or MP projected from the unit's start hex; only reasons that hold from any anchor (destination occupied, out of bounds, unit immobile) MAY be shown for a hex the envelope does not offer. The map's rendering of these options is owned by the Reachable Hex Overlay by MP Type and Path Preview on Hover requirements in `tactical-map-interface`.

#### Scenario: Single click is the fast default

- **WHEN** the player clicks a reachable destination hex with no prior waypoints
- **THEN** the system SHALL route the cheapest path from the unit to that hex as one leg

#### Scenario: Intermediate waypoint forces a strategic route

- **GIVEN** a destination reachable via a cheap open-ground route and a costlier wooded route
- **WHEN** the player clicks a wooded hex first and then the destination
- **THEN** the path SHALL route unit → wooded waypoint → destination
- **AND** the Cost Ledger SHALL reflect the costlier wooded legs, not the cheapest direct route

#### Scenario: Popping the last waypoint

- **GIVEN** a composed path with two waypoints
- **WHEN** the player clicks the last waypoint (or presses Backspace)
- **THEN** the final leg SHALL be removed
- **AND** the ledger total, envelopes, and palette gating SHALL recompute to the one-waypoint state

#### Scenario: Ignored clicks are withheld

- **GIVEN** the composer is active for the selected unit
- **WHEN** the player clicks the unit's own hex, or clicks an unreachable hex after placing a waypoint
- **THEN** the composed path SHALL be unchanged
- **AND** no movement SHALL be declared, turned or committed
- **AND** outside the Movement phase, hex clicks SHALL still reach the ordinary session handler

#### Scenario: Backspace pops one waypoint per press

- **GIVEN** a composed path with waypoints
- **WHEN** the player presses Backspace with Ctrl, Cmd or Alt held, as an auto-repeat, while a modal dialog is open, or after another handler has claimed the event
- **THEN** the path SHALL NOT change
- **AND** each plain press SHALL pop exactly one waypoint

#### Scenario: Follow-on options start at the last waypoint

- **GIVEN** a unit with Walk 5 / Run 8 / Jump 5 facing South at (-1,-4) that has walked to a first waypoint at (-1,-3) for 2 MP
- **AND** entering heavy woods at (-1,-2) costs 3 MP
- **WHEN** the envelope renders
- **THEN** (-1,-2) SHALL be offered at Walk 5, Run 5 and Jump 2
- **AND** hovering (-1,-2) SHALL preview a cumulative 5 MP
- **AND** (-1,-3) SHALL NOT be offered

#### Scenario: Every offered hex is one a click appends

- **GIVEN** a draft with one or more waypoints, with or without a final-facing turn at the last waypoint
- **WHEN** the player hovers any board hex other than the last waypoint
- **THEN** the hex SHALL be offered exactly when the hover preview reaches it
- **AND** the offered MP for the mode a click would route SHALL equal the preview's cumulative MP

#### Scenario: A picked final facing does not limit the next leg

- **GIVEN** the Walk 5 / Run 8 / Jump 5 unit above after its first waypoint at (-1,-3) for 2 MP, arriving facing South
- **AND** a final facing of North picked there for 3 MP, so the Walk ledger reads 5
- **WHEN** the envelope renders and the player hovers (-1,-2)
- **THEN** (-1,-2) SHALL be offered at Walk 5, Run 5 and Jump 2, and the preview SHALL read a cumulative 5 MP
- **AND** the draft and its Cost Ledger SHALL keep the 3 MP turn until the player clicks
- **AND** clicking (-1,-2) SHALL drop the turn and leave a Walk ledger of 5

#### Scenario: A mode over budget only by the picked turn is offered

- **GIVEN** a draft whose route costs 3 MP under Walk 5 and a 3 MP final-facing turn, so Walk reads over budget
- **WHEN** the envelope renders
- **THEN** Walk SHALL be offered for every next leg of at most 2 MP, at the cumulative MP the click leaves

#### Scenario: A later step is not the move's first step

- **GIVEN** water directly ahead of the first waypoint
- **WHEN** the envelope renders
- **THEN** Run SHALL NOT be offered into the water, because only the move's first step may run into water
- **AND** a click on the water under a locked Run SHALL change nothing

#### Scenario: Hover keeps one option per mode

- **GIVEN** a hex the envelope offers at Walk 4, Run 4 and Jump 2
- **WHEN** the player hovers it, including when a separate hover reading for one mode is blocked
- **THEN** the hex SHALL still carry exactly Walk 4, Run 4 and Jump 2, each once and each reachable
- **AND** a hex offered under one mode only SHALL carry that single option when hovered

#### Scenario: Start-based reach is withheld after a waypoint

- **GIVEN** a draft with a waypoint
- **WHEN** the player hovers a hex the follow-on envelope does not offer
- **THEN** hover SHALL NOT present the hex as reachable or show MP from the unit's start hex
- **AND** it MAY show only a destination-occupied, out-of-bounds or unit-immobile reason

### Requirement: Cost Ledger

The composer SHALL display a Cost Ledger listing every composed Intent Item with its MP cost and a running total, evaluated against each candidate Movement Budget (Walk/Run/Jump MP as modified by damage and heat). The ledger SHALL update on every composition edit. Each budget SHALL be compared with that budget's own ledger total, and posture items SHALL keep their own MP under every budget. A Walk or Run total SHALL add each routed leg's MP and the final-facing turn's MP. A Jump total SHALL price each leg as one MP per hex of straight-line distance between its two anchors, whatever mode routed it, with no terrain, elevation or turning MP, and SHALL charge no final-facing turn, as `movement-system` charges a jump (MegaMek `48fcb2f64` `MoveStep.java:3293`, `MoveStep.java:3382-3384`, `TurnStep.java:77-79`). Whether a budget affords the composition SHALL come from the route-checked budget set that the Budget Resolver uses; when a budget's MP covers its total but Lock In would reject the composed route under that mode, its entry SHALL read `route blocked` instead of a remaining-MP figure.

The ledger rows and total SHALL show the breakdown of one selected budget: the mode the player picked, else the single Forced Mode, else Walk. Under Jump the path row SHALL read Jump with the summed leg distances, the total SHALL read Jump total, and any final-facing row SHALL read free on Jump at 0 MP; standing MP already paid this phase SHALL stay its own row under every budget. Selecting a budget SHALL NOT change the budget entries, lock a mode or commit.

The Jump total is a conservative route allowance. Where Lock In charges a Jump differently from the summed leg distances, as when a bent route lands nearer its start than its legs add up to, Jump affordability SHALL still use the summed leg distances, the ledger SHALL label that figure Jump route and SHALL also show the landing MP Lock In charges, and the Jump consequences SHALL report Lock In's heat. A nearer landing SHALL NOT make a route over the Jump allowance affordable. Where the two figures agree, no separate landing figure SHALL be shown.

#### Scenario: Ledger totals against damaged budgets

- **GIVEN** a unit with 2 engine criticals reducing budgets to Walk 2 / Run 3
- **WHEN** the player composes Careful Stand (2 MP)
- **THEN** the ledger SHALL show total 2 MP with Walk marked affordable-exhausted (0 MP remaining) and Run marked affordable (1 MP remaining)

#### Scenario: A budget whose route Lock In would reject

- **GIVEN** a composed route within the Walk and Run MP that only a Jump declaration passes the commit check
- **WHEN** the ledger renders
- **THEN** the Walk and Run entries SHALL read `route blocked` and SHALL NOT show MP left
- **AND** the Jump entry SHALL show its remaining MP

#### Scenario: Each budget uses its own total

- **GIVEN** a composed path followed by a final-facing turn that `movement-system` does not charge under Jump
- **WHEN** the ledger renders
- **THEN** the turn SHALL count toward the Walk and Run entries
- **AND** the Jump entry SHALL be unchanged by the turn

#### Scenario: Jump prices each leg by distance and turns free

- **GIVEN** a unit with Walk 5 / Run 8 / Jump 5 at (-3,-2) facing North whose ground route to (-2,-4) runs via (-2,-3) for 4 MP
- **AND** a final-facing turn to Northeast costs 1 MP on the ground
- **WHEN** the budgets are priced
- **THEN** the Walk and Run totals SHALL be 5 MP
- **AND** the Jump total SHALL be 2 MP with the Jump heat for 2 hexes

#### Scenario: An overland leg a jump clears stays affordable to Jump

- **GIVEN** a unit with Walk 4 / Run 6 / Jump 3 and a composed 6 MP ground leg to a hex two hexes away
- **WHEN** the budgets are priced
- **THEN** Walk SHALL be unaffordable at 6 MP, Run affordable at 6 MP and Jump affordable at 2 MP

#### Scenario: The ledger shows the selected budget's breakdown

- **GIVEN** the 4 MP ground route and 1 MP final-facing turn above, with no budget picked and more than one affordable
- **WHEN** the ledger renders
- **THEN** it SHALL show a 4 MP path row, a 1 MP Turn to Facing (Walk/Run) row and Total 5 MP
- **AND** after the player picks Jump it SHALL show a 2 MP Jump row, a 0 MP Turn to Facing (free on Jump) row and Jump total 2 MP
- **AND** the budget entries SHALL still read Walk 5 (0 left) and Jump 5 (3 left), no mode SHALL be locked and nothing SHALL commit
- **AND** picking Walk or Run SHALL restore the ground rows
- **AND** a single Forced Jump SHALL show the Jump breakdown without a pick

#### Scenario: Route allowance and landing MP differ on a bent jump

- **GIVEN** a unit with Walk 5 / Run 8 / Jump 5 at (0,0) whose composed legs run (0,0) to (0,-2) and (0,-2) to (2,-2)
- **WHEN** the Jump budget is route-checked
- **THEN** its route MP SHALL be 4, it SHALL be affordable and it SHALL report a landing charge of 2 MP with Lock In's heat of 3
- **AND** with Jump selected the ledger SHALL read Jump route 4 MP and Landing costs 2 MP
- **AND** a further leg from (2,-2) to (2,0) SHALL make Jump unaffordable at 6 MP even though the landing at (2,0) is 2 hexes from the start
- **AND** a single straight leg SHALL report no separate landing charge

### Requirement: Live Intersection

On every composition edit, the system SHALL recompute the set of Movement Budgets that afford the composed total and SHALL block unaffordable additions at the source: map hexes no remaining budget can reach SHALL NOT be placeable as waypoints, and palette items whose cost exceeds every remaining budget SHALL be disabled. It SHALL NOT be possible to compose an intent that no budget affords through composer interactions.

#### Scenario: Reach shrinks as posture consumes budget

- **GIVEN** a unit with Walk 4 / Run 6 and an empty composition
- **WHEN** the player adds a 2 MP posture action
- **THEN** the placeable-hex set SHALL recompute to at most 2 MP of walk reach and 4 MP of run reach

#### Scenario: World change mid-composition is the only recompose path

- **GIVEN** a composed intent affordable under Run
- **WHEN** an external state change (e.g. heat gain) reduces the Run budget below the composed total
- **THEN** the newly unaffordable ledger rows SHALL be flagged
- **AND** Lock-In SHALL be blocked until the player removes items to fit an affordable budget

### Requirement: Budget Resolver and Explicit Lock-In

After composition, the resolver SHALL present every Movement Budget that affords the composed intent, each with its consequences (heat generated per `movement-system`, attacker to-hit modifier). The affordable set SHALL be route-checked: each budget's declaration of the composed sequence SHALL pass through the same commit check Lock In uses, and a budget that check rejects SHALL NOT be offered. The resolver SHALL NOT auto-select any mode, including the cheapest, and SHALL NOT commit without an explicit player Lock-In. When exactly one budget affords the intent, the resolver SHALL present it as Forced Mode — a single option that still requires the explicit Lock-In. With nothing composed, the Lock-In control SHALL offer Hold position, which commits a Stationary activation. Lock-In SHALL commit the entire composed sequence atomically into the existing movement declaration path. Only events that a Lock-In appends SHALL decide whether the engine accepted it. When the engine declines a Lock-In, the composer SHALL keep the draft unlocked, drop any staged move, keep the unit selected and show a notice beside Lock In that does not state the reason. Budget pricing, the ledger breakdown, the follow-on envelope and the hover preview SHALL be projections only: they SHALL NOT append events, SHALL NOT add or change any event type or payload, and SHALL NOT change the declaration a Lock-In commits.

#### Scenario: Multiple affordable modes require an explicit choice

- **GIVEN** a composed intent of 3 MP for a unit with Walk 4 / Run 6
- **WHEN** the resolver renders
- **THEN** Walk and Run SHALL both be offered with their heat and attacker to-hit consequences
- **AND** no mode SHALL be pre-committed (a TSM-equipped unit MAY deliberately choose Run for the heat)

#### Scenario: Forced Mode is still explicit

- **GIVEN** a composed intent only Run can afford
- **WHEN** the resolver renders
- **THEN** Run SHALL be presented as the single Forced Mode option
- **AND** the sequence SHALL NOT commit until the player activates Lock-In

#### Scenario: Route-checked options

- **GIVEN** a composed route that only a Jump declaration passes the commit check
- **WHEN** the resolver renders
- **THEN** Jump SHALL be the single Forced Mode option with the heat Lock In would report
- **AND** Walk and Run SHALL NOT be offered

#### Scenario: Hold position with nothing composed

- **GIVEN** an empty composition, including for a unit with 0 MP
- **WHEN** the resolver renders
- **THEN** the Lock-In control SHALL read Hold position
- **AND** activating it SHALL commit a Stationary activation

#### Scenario: Lock-In commits the whole sequence

- **WHEN** the player activates Lock-In and the engine accepts the declaration
- **THEN** the posture actions, path legs, pivot facing changes, and final facing SHALL enter the movement declaration path as one atomic declaration
- **AND** the composition SHALL reset for the next activation

#### Scenario: A declined Lock-In keeps the draft

- **GIVEN** a composed Walk whose destination a fogged enemy occupies
- **WHEN** the player activates Lock-In and the engine appends only `MovementInvalid`
- **THEN** the composed items SHALL remain with no locked mode, no staged move and the unit still selected
- **AND** the composer SHALL show "Move declined. Your draft is kept. Adjust the route and try again." beside Lock In without naming the occupant
- **AND** the notice SHALL clear when the player picks a mode, edits the draft or another unit is shown
- **AND** no notice SHALL appear when the engine accepts the move or when the commit never reached the engine

#### Scenario: An earlier declaration does not count as acceptance

- **GIVEN** the event log already holds a `MovementDeclared` for the unit
- **WHEN** a new Lock-In for the unit is rejected
- **THEN** the composer SHALL treat that Lock-In as declined

#### Scenario: Pricing and previews append no events

- **GIVEN** a composed draft in an active session
- **WHEN** the player places or pops waypoints, picks a final facing, hovers hexes or selects budgets without Lock-In
- **THEN** the session event log SHALL be unchanged
- **AND** a later Lock-In SHALL commit through the existing movement declaration path with the existing event types

### Requirement: Single Movement Authority

The Movement Intent Composer SHALL be the sole surface for movement composition and mode selection on the tactical HUD. The action dock SHALL NOT render movement-mode selector buttons, and the map SHALL NOT render a second interactive mode selector; the dock retains facing, phase, and utility commands and hosts the composer's posture palette. While the composer owns the order, the dock and the map context menus SHALL withhold the immediate in-place Rotate Left and Rotate Right commands, a facing change SHALL be drafted through the map's facing picker (see Turn in Place Draft), and the dock SHALL NOT repeat the movement cost and blocked-reason preview that the composer and the map hover already show. Without the composer, an in-place rotation SHALL require a confirmation stating that it ends the unit's movement for the turn, and SHALL NOT be undoable.

#### Scenario: No competing movement selector exists

- **WHEN** the Movement phase HUD renders for the active unit
- **THEN** exactly one movement composition surface (the composer) SHALL be interactive
- **AND** any map-rendered mode/cost readout SHALL be non-interactive

#### Scenario: In-place rotation is withheld from the composer's order

- **GIVEN** the composer is active
- **WHEN** the dock and context menus build their facing commands
- **THEN** Torso Twist SHALL be the only facing command offered

#### Scenario: An in-place rotation without the composer asks first

- **GIVEN** the composer is not active during the Movement phase
- **WHEN** the player chooses Rotate Left or Rotate Right
- **THEN** a confirmation SHALL state that the turn ends the unit's movement for the turn
- **AND** the rotation SHALL commit only after confirmation and SHALL NOT be undoable

#### Scenario: One movement hover preview

- **GIVEN** the composer is active
- **WHEN** the pointer moves between hexes
- **THEN** the dock content SHALL stay the same, leaving movement readings to the map hover and the composer
- **AND** weapon and physical previews SHALL remain in the dock

### Requirement: Turn in Place Draft

The map's facing picker SHALL anchor at the unit's current hex while the composition has no waypoint and at the last waypoint otherwise. At the current hex it SHALL start collapsed behind a Turn in place control, and opening it SHALL change nothing. Picking a facing other than the start facing SHALL draft a same-hex turn: a locomotion item with no legs that carries the turning MP `movement-system` charges for it. The drafted turn SHALL be a ground move only, SHALL be replaced by any map destination the player places, and SHALL commit only through Lock-In.

At the last waypoint, picking a facing SHALL replace the draft's final facing and its turning MP rather than add to them, so the draft holds at most one final-facing turn, priced as the turning MP Lock In adds for that facing under `movement-system`. Placing or popping a waypoint SHALL drop the final-facing turn and its MP and SHALL reset the final facing to the new path end.

#### Scenario: Opening the picker drafts nothing

- **GIVEN** an active composer with no waypoint
- **WHEN** the player opens Turn in place
- **THEN** the picker SHALL anchor at the unit's hex with the current facing selected
- **AND** no movement action SHALL be dispatched, and nothing SHALL commit until Lock-In

#### Scenario: The drafted turn is a removable ledger row

- **GIVEN** the Turn in place picker is open
- **WHEN** the player picks a facing other than the start facing
- **THEN** the ledger SHALL show one removable Turn in Place row with its turning MP, including a 0 MP turn after standing
- **AND** picking the start facing again, removing the row or pressing Backspace SHALL restore the prior composition
- **AND** a posture edit SHALL drop the drafted turn so the player picks the facing again at its new price

#### Scenario: A map destination replaces the drafted turn

- **GIVEN** a drafted turn in place
- **WHEN** the player places a waypoint
- **THEN** the waypoint SHALL be routed as if no turn were drafted
- **AND** the drafted turn and its cost SHALL be dropped
- **AND** the picker SHALL move to the last waypoint as the Final facing picker

#### Scenario: The drafted turn commits as a ground move

- **GIVEN** a drafted turn in place
- **WHEN** the resolver renders and the player locks in a ground mode
- **THEN** Jump SHALL NOT be offered
- **AND** Lock-In SHALL declare a zero-hex move at the start hex with the chosen facing under the chosen mode
- **AND** the engine's commit check SHALL accept or reject that declaration as it does any other

#### Scenario: A new final facing replaces the earlier turn

- **GIVEN** a composed path whose final facing at the last waypoint was turned for 1 MP
- **WHEN** the player picks another facing at that waypoint
- **THEN** the ledger SHALL show at most one Turn to Facing row, carrying only the new facing's turning MP
- **AND** the ground totals SHALL include that turning MP once and none of the earlier turn's MP

#### Scenario: Editing the path drops the final-facing turn

- **GIVEN** a composed path with a final-facing turn at the last waypoint
- **WHEN** the player places another waypoint or pops the last one
- **THEN** the final-facing turn and its MP SHALL leave the ledger
- **AND** the final facing SHALL be the facing at the new path end
