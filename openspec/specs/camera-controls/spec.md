# camera-controls Specification

## Purpose

Defines Camera Controls requirements for Camera Pan, Camera Zoom, Unit Focus, and Hotkey Help Overlay, preserving the source-of-truth scope introduced by archived change add-minimap-and-camera-controls.

## Requirements
### Requirement: Camera Pan

The camera controls system SHALL support panning via mouse click-drag
and keyboard shortcuts.

#### Scenario: Click-drag pans camera

- **GIVEN** the map is displayed at zoom 1.0
- **WHEN** the user click-drags on an empty hex
- **THEN** the camera SHALL pan by the drag delta in pixels
- **AND** the unit selection SHALL NOT change

#### Scenario: Arrow keys pan by one hex worth

- **GIVEN** no modal overlay is active
- **WHEN** the user presses an arrow key (or WASD equivalent)
- **THEN** the camera SHALL pan by approximately one hex width in the
  corresponding direction

#### Scenario: Pan clamps to map bounds

- **GIVEN** the camera is at the left edge of the map
- **WHEN** the user pans further left
- **THEN** the camera SHALL clamp at the map's left edge
- **AND** no empty space beyond the map SHALL scroll into view

### Requirement: Camera Zoom

The camera controls SHALL use a common manual zoom range of 0.3× to 3× for the wheel, keyboard, pinch and map toolbar. The opening camera fit SHALL leave room for closer inspection.

#### Scenario: Scroll wheel zooms with cursor anchor

- **GIVEN** the cursor is over a specific hex and the camera can pan to retain that anchor
- **WHEN** the user scrolls to zoom in
- **THEN** the hex beneath the cursor SHALL remain beneath the cursor after the zoom (within 1px tolerance)

#### Scenario: Keyboard zoom

- **GIVEN** no modal overlay is active
- **WHEN** the user presses `+` or `-`
- **THEN** zoom SHALL be multiplied or divided by 1.1 respectively, within the manual limits

#### Scenario: Switching inputs at the limits

- **GIVEN** the player reaches 3× with any supported input
- **WHEN** the player asks to zoom in with another input
- **THEN** zoom SHALL stay at 3×
- **AND** at 0.3× a further zoom-out request SHALL keep zoom at 0.3×

#### Scenario: Automatic fit leaves inspection room

- **GIVEN** the viewer-known units form a tight group
- **WHEN** the opening or reset view fits that group
- **THEN** the fit SHALL stop at or below 2×
- **AND** manual zoom SHALL still reach 3×

### Requirement: Unit Focus

The camera controls system SHALL support centering on a unit via
double-click and keyboard shortcut.

#### Scenario: Double-click centers on unit

- **GIVEN** a unit token is on-screen
- **WHEN** the user double-clicks the token
- **THEN** the camera SHALL center on the unit's hex
- **AND** the unit SHALL be selected
- **AND** center animation SHALL ease over 200ms

#### Scenario: Low-zoom focus bumps zoom

- **GIVEN** the zoom is 0.4 when the user double-clicks a unit
- **WHEN** the focus action runs
- **THEN** zoom SHALL bump to 0.8 before centering

#### Scenario: Space recenters on selected unit

- **GIVEN** a unit is selected
- **WHEN** the user presses Space
- **THEN** the camera SHALL center on that unit

### Requirement: Hotkey Help Overlay

The camera controls system SHALL provide a hotkey help overlay triggered by the `?` key. The overlay SHALL take the movement, map-rotation and firing-arc keys from the same shortcut owner the key listeners use, so the help never names a key the board does not answer to. The movement keys themselves are specified by `tactical-movement-intent`.

#### Scenario: Help overlay opens

- **GIVEN** no modal overlay is active
- **WHEN** the user presses `?`
- **THEN** the hotkey help overlay SHALL open
- **AND** list camera, movement, overlay, combat, and help hotkeys grouped

#### Scenario: Help lists the keys the board answers to

- **GIVEN** the hotkey help overlay is open
- **WHEN** the player reads its groups
- **THEN** the Camera group SHALL list `Q` and `E` as rotating the tabletop or isometric view while the map has focus
- **AND** the Movement group SHALL list `U`, `C`, `H`, `P` and `V` with their postures and Backspace for removing the last waypoint
- **AND** the Overlays group SHALL list `Shift+A`, not `A`, for firing arcs

#### Scenario: Esc closes help overlay

- **GIVEN** the hotkey help overlay is open
- **WHEN** the user presses Esc
- **THEN** the overlay SHALL close

#### Scenario: First-time prompt

- **GIVEN** a user has never opened the hotkey help
- **WHEN** their session starts
- **THEN** a subtle "Press ? for shortcuts" prompt SHALL render briefly
- **AND** the prompt SHALL NOT re-appear after first dismissal
- **AND** where the prompt names the firing-arc key it SHALL name `Shift+A`

### Requirement: Reduced Motion Disables Camera Easing

The camera controls system SHALL honor `prefers-reduced-motion` by
disabling camera easing animations.

#### Scenario: Reduced motion snaps focus

- **GIVEN** `prefers-reduced-motion: reduce` is set
- **WHEN** the user double-clicks a unit
- **THEN** the camera SHALL snap to center instantly
- **AND** no easing animation SHALL play

### Requirement: Isometric Camera Rotation

The camera system SHALL provide discrete isometric battlefield rotation across
six 60-degree headings, exposed through a player-facing control, preserving the
centered view target across heading changes and honoring reduced-motion
preferences for any rotation transition.

#### Scenario: Player rotates the battlefield through discrete headings

- **GIVEN** the tactical map is in isometric mode
- **WHEN** the player activates the rotate control (or its hotkey)
- **THEN** the camera SHALL advance to the adjacent discrete heading
- **AND** the scene SHALL re-render with depth ordering correct for the new heading
- **AND** repeated activation SHALL cycle through all six headings back to the original

#### Scenario: Rotation preserves the centered view target

- **GIVEN** the isometric camera is centered on a unit or hex
- **WHEN** the player rotates to another heading
- **THEN** the centered target SHALL remain within the viewport after the rotation
- **AND** subsequent center-on requests SHALL account for the active heading's transform

#### Scenario: Reduced motion disables rotation transition animation

- **GIVEN** the player has reduced motion enabled
- **WHEN** the camera changes heading
- **THEN** the heading change SHALL apply instantly without interpolated transition
- **AND** the resulting scene SHALL be identical to the animated path's end state

#### Scenario: Rotation control is unavailable in top-down mode

- **GIVEN** the tactical map is in top-down mode
- **WHEN** the camera controls render
- **THEN** the isometric rotate control SHALL be hidden or disabled
- **AND** entering isometric mode SHALL restore the control with the last active heading

### Requirement: Board Hotkey Ownership

The board's camera and overlay hotkeys SHALL act only on keystrokes no other owner claims. They SHALL ignore keys typed into form fields, keys during text composition, keys another handler has already claimed, and keys while a modal dialog other than the hotkey help overlay is rendered. Ctrl, Cmd and Alt chords SHALL pass to the browser. Plain `A` in either case SHALL pan left, and only `Shift+A` SHALL toggle firing arcs. While the host reports a modal overlay open, or another board hides the SVG board, camera and overlay keys SHALL be ignored, while Esc and `?` still act. These guards cover the board hotkeys only; the phase advance key is specified by `tactical-map-interface`.

#### Scenario: An open dialog owns the keyboard

- **GIVEN** an application dialog is rendered
- **WHEN** the player presses pan, zoom, overlay, help or Space keys
- **THEN** the camera SHALL NOT move and no overlay or help toggle SHALL fire
- **AND** Space on a focused dialog button SHALL activate that button without recentering
- **AND** ordinary shortcuts SHALL work again once the dialog closes

#### Scenario: Firing arcs need Shift

- **WHEN** the player presses `a`, then `A` without Shift (for example with Caps Lock), then `Shift+A`
- **THEN** the first two presses SHALL each pan left
- **AND** only `Shift+A` SHALL toggle the firing-arc overlay

#### Scenario: Chords belong to the browser

- **WHEN** the player presses Ctrl+S, Cmd+W, Alt+M or Ctrl+Shift+A
- **THEN** no camera or overlay action SHALL run
- **AND** the browser's default action SHALL NOT be prevented

#### Scenario: Held keys

- **GIVEN** the player holds a key down so it auto-repeats
- **WHEN** the key is an overlay toggle
- **THEN** the overlay SHALL flip once per press
- **AND** a held pan key SHALL keep panning

#### Scenario: A hidden board ignores board keys

- **GIVEN** another board replaces the SVG board
- **WHEN** the player presses pan, zoom, Space or overlay keys
- **THEN** none of them SHALL act on the hidden board
- **AND** Esc and `?` SHALL still act

#### Scenario: Form fields keep their keystrokes

- **GIVEN** focus is in a text input
- **WHEN** the player types `A` or presses an arrow key
- **THEN** no camera or overlay action SHALL run

#### Scenario: Space recenters only on a selection

- **GIVEN** no dialog owns the keyboard
- **WHEN** the player presses Space
- **THEN** the camera SHALL recenter only when a unit is selected
