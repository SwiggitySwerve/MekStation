## MODIFIED Requirements

### Requirement: Tab Bar Display

The system SHALL display a horizontal tab bar with icon-based toolbar actions.

#### Scenario: Tab bar rendering

- **WHEN** at least one unit tab exists
- **THEN** tab bar appears with slate-800 background
- **AND** bottom border separates tabs from content
- **AND** the Add Unit button follows the last unit tab, browser style, and the unit commands (the save state, Save and the "…" Unit Actions menu) sit together at the right edge

#### Scenario: No tabs state

- **WHEN** no unit tabs exist
- **THEN** the workbench shows the starting settings alongside Load from Library and available classic designs
- **AND** the player can configure a draft without opening a picker

### Requirement: Tab Creation

The customizer SHALL let the player create a unit with the selected starting settings in one step from the empty workbench. The same controls SHALL be available while another unit is open.

#### Scenario: A BattleMech with custom settings

- **WHEN** a player chooses a chassis weight, walking speed, tech base and year
- **THEN** the form shows the weight class, movement, engine rating and available tonnage from the same starting build as the editor
- **AND** the player can see that year and tech base affect the equipment list
- **AND** the new draft uses the chosen values even if its weight differs from every preset

#### Scenario: Quick Fill and invalid years

- **WHEN** the player activates Quick Fill
- **THEN** the preset sets tonnage and Walk MP without replacing the chosen year or tech base
- **AND** the player can change either setting without remaining bound to a preset
- **AND** submitting a missing or out-of-range year keeps the form open, announces the valid range and focuses the visible Year field without creating a tab

#### Scenario: Start equipping the draft

- **WHEN** a new BattleMech has an empty loadout and the player is outside Equipment
- **THEN** Browse Equipment opens the catalog and puts keyboard focus on search without modifying the draft
- **AND** a phone keeps its separate loadout control accessible

#### Scenario: A family-specific starter

- **WHEN** a player selects a different family
- **THEN** the form offers only settings the family can actually use
- **AND** a starter's displayed movement, class and squad details agree with the created unit wherever shown

#### Scenario: Open a second unit

- **WHEN** the player opens starting settings from Add Unit or with the New Unit shortcut
- **THEN** the dialog identifies itself, keeps keyboard focus inside and returns focus on cancellation
- **AND** cancelling leaves the open unit and the number of tabs unchanged

### Requirement: Tab Context Menu

The active unit's actions SHALL offer duplication when the editor can create an independent editable copy.

#### Scenario: Duplicate an editable BattleMech

- **WHEN** a player duplicates the active BattleMech
- **THEN** a new tab holds a copy of its current design under its own identity
- **AND** editing the copy leaves the source unchanged

#### Scenario: No source for a copy

- **WHEN** no unit is open or the current editor cannot duplicate the unit
- **THEN** the customizer does not present a copy command that would create a blank draft

### Requirement: Toolbar Icon Actions

The tab bar SHALL offer creation and loading from the Add Unit command.

#### Scenario: Add Unit from an open draft

- **WHEN** the player activates Add Unit beside the open tabs
- **THEN** the picker offers a default blank BattleMech, starting settings and library selection
- **AND** opening starting settings uses the same form as the empty workbench

#### Scenario: Keyboard shortcuts

- **WHEN** user presses Ctrl+N (or Cmd+N on Mac) in customizer
- **THEN** NewTabModal opens
- **WHEN** user presses Ctrl+O (or Cmd+O on Mac) in customizer
- **THEN** UnitLoadDialog opens

### Requirement: Empty State Actions

The empty state SHALL provide quick access to unit creation and loading.

#### Scenario: A direct choice of starting point

- **WHEN** the customizer has no open units
- **THEN** Build a Unit offers starting settings and Load from Library independently
- **AND** on desktop the form appears beside the available designs
- **AND** on a phone the library remains accessible above the form
- **AND** the buttons and radio targets are at least 44 CSS pixels high
- **AND** the checked option has a visible mark and an accessible checked state

#### Scenario: Empty state quick-start units

- **WHEN** empty state is displayed and the canonical unit index has loaded
- **THEN** up to four well-known canonical BattleMechs (Locust LCT-1V, Hunchback HBK-4G, Marauder MAD-3R, Atlas AS7-D) appear as quick-start chips showing the unit name, whole-ton size without decimals (e.g. "20 t · Light") and weight class, each at least 44px tall
- **AND** a unit missing from the index is not shown, and no chips appear if the index is empty or fails to load
- **AND** clicking a chip loads that unit through the same load path as choosing it in the Add Unit dialog (as a canonical unit, opening it in a new tab)
- **AND** the chips are disabled while a unit is loading

#### Scenario: Create without a catalog

- **WHEN** the player chooses Create Unit while the library is still loading or unavailable
- **THEN** the app opens the draft with the selected settings in a new tab
- **AND** loading a unit from the library remains a separate action

#### Scenario: Add Unit dialog has one primary action

- **WHEN** the Add Unit dialog opens
- **THEN** "New Blank Unit" is the only primary (filled) button and sits left-aligned beside a secondary outlined button labelled "Set Up a New Unit…", both the same height with a 12px gap
- **AND** the explanation "A 50-ton Inner Sphere Mech." sits directly under "New Blank Unit" only, starting at that button's left edge, and is linked to it with aria-describedby
- **AND** the secondary button has its own caption, "Pick type, tonnage and tech.", directly under it and linked to it with aria-describedby; from 640px each caption stays on one line (it may run past its button), so no word is left alone on a second line
- **AND** the footer reads Cancel, then "Select a unit to load" directly beside the disabled Load Unit as its reason (directly above it on phones, at 13px), linked to the button with aria-describedby
- **AND** the two button captions and the "Or start from a catalog unit…" line under them share one 13px size
- **AND** from 640px the Year column keeps 32px of padding before its right-aligned years, so it reads apart from the right-aligned Weight column beside it
- **AND** unselected catalog rows take the raised-surface tint on hover, and the selected row keeps its amber tint, left bar and check
- **AND** on phones the catalog list ends on a whole row above the sticky footer (`useWholeRowsHeight` cuts the list to the last row that fits; any spare height stays empty) and snaps row by row while scrolling, so no row is ever cut in half and no text is faded
- **AND** disabled Load Unit uses the shared disabled-button style (`disabledButtonClasses` in `src/components/ui/Button.tsx`): a solid 1px outline in the default border color (about 2.3:1 against the panel, so the button's shape stays visible), never dashed (dashed means an empty slot to fill), no fill, and secondary text dimmed to 85% (about 6:1); unavailable Undo and Redo use the app's disabled treatment, except the workbench section bar's icon-only Undo and Redo, which are ghost buttons and show a dimmed symbol with no outline
- **AND** on phones the two buttons sit side by side in two equal columns, each followed by its own caption in 13px secondary text, short enough to stay one even line in its column at 390px, so the catalog list keeps more height
- **AND** from 640px the three catalog filters share the filter row in equal widths
- **AND** both buttons keep at least 44px touch targets

#### Scenario: Add Unit dialog catalog table names its columns truthfully

- **WHEN** the Add Unit dialog lists catalog units on a screen 640px or wider
- **THEN** the table's last column is headed "Era", because it shows each unit's era (for example "Dark Age" or "Clan Invasion"); saved designs show "Custom" in that cell, and the "All Sources" filter still separates catalog units from saved designs

#### Scenario: Empty state icon matches the palette

- **WHEN** the empty state is displayed
- **THEN** the Build a Unit heading uses the accent mech icon where there is room for it

#### Scenario: Empty state load unit

- **WHEN** user clicks "Load from Library" in empty state
- **THEN** UnitLoadDialog opens


#### Scenario: Phone library dialog footer

- **WHEN** the Add Unit dialog is displayed on a phone
- **THEN** the result count occupies its own line above a full-width Load Unit button
- **AND** when no unit is selected, "Select a unit to load" is the button helper text, at 13px directly above the button
- **AND** the scrollable unit list has bottom padding so its last row can be fully revealed above the footer
