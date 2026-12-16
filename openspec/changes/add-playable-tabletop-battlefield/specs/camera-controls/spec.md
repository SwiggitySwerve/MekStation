## MODIFIED Requirements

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

## ADDED Requirements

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
