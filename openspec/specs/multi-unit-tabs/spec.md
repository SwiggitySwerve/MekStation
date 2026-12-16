# multi-unit-tabs Specification

## Purpose

Defines Multi Unit Tabs requirements for Tab Bar Display, Tab Rendering, Tab Selection, and Tab Creation, preserving the source-of-truth scope introduced by archived change add-customizer-ui-components.

## Requirements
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

### Requirement: Tab Rendering

Each tab SHALL display unit name with modification indicator.

#### Scenario: Tab display

- **WHEN** tab renders
- **THEN** unit name is shown (truncated at 48 chars max)
- **AND** a background (inactive) tab shows the accent modified dot, named "Changes not saved to library", if unsaved changes exist; the active unit's save state is spelled out beside the Save button instead (for example "Not in Library · Draft Saved" on one line), so the header never repeats the same dot
- **AND** on phones too the name stays on one line and ends in an ellipsis when it does not fit; the tab's accessible name and tooltip keep the full name
- **AND** close button appears on hover

#### Scenario: Active tab styling

- **WHEN** tab is active
- **THEN** tab has slate-700 background
- **AND** text is slate-100
- **AND** blue bottom border indicates selection

#### Scenario: Inactive tab styling

- **WHEN** tab is inactive
- **THEN** tab has transparent background
- **AND** text is slate-400
- **AND** hover shows slate-700/50 background

### Requirement: Tab Selection

Users SHALL be able to switch between tabs by clicking.

#### Scenario: Tab selection

- **WHEN** user clicks inactive tab
- **THEN** clicked tab becomes active
- **AND** tab content updates to show selected unit
- **AND** previous tab maintains its state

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

### Requirement: Tab Renaming

Users SHALL be able to rename tabs by double-clicking the name.

#### Scenario: Enter edit mode

- **WHEN** user double-clicks tab name
- **THEN** name becomes editable input
- **AND** input is auto-focused
- **AND** current name is selected

#### Scenario: Confirm rename

- **WHEN** user presses Enter or clicks outside input
- **THEN** new name is saved
- **AND** input returns to text display

#### Scenario: Cancel rename

- **WHEN** user presses Escape
- **THEN** edit is cancelled
- **AND** original name is restored

### Requirement: Tab Closing

Users SHALL be able to close any tab including the last one.

#### Scenario: Close last tab

- **WHEN** user closes the last remaining tab
- **THEN** tab is closed
- **AND** empty state is displayed
- **AND** URL navigates to /customizer (base route)

#### Scenario: Close button visibility

- **WHEN** tab renders
- **THEN** close button is always visible (not just on hover)

---

### Requirement: Tab Context Menu

The active unit's actions SHALL offer duplication when the editor can create an independent editable copy.

#### Scenario: Duplicate an editable BattleMech

- **WHEN** a player duplicates the active BattleMech
- **THEN** a new tab holds a copy of its current design under its own identity
- **AND** editing the copy leaves the source unchanged

#### Scenario: No source for a copy

- **WHEN** no unit is open or the current editor cannot duplicate the unit
- **THEN** the customizer does not present a copy command that would create a blank draft

### Requirement: State Persistence

Tab state and unit configuration SHALL be preserved across browser sessions and tab navigation.

#### Scenario: Session save

- **WHEN** user makes changes
- **THEN** state is saved to localStorage via Zustand
- **AND** save is debounced to reduce writes

#### Scenario: Session restore

- **WHEN** user reopens customizer
- **THEN** previous tabs are restored
- **AND** active tab is restored
- **AND** modification flags are preserved

#### Scenario: Session restore with invalid tab IDs

- **WHEN** user reopens customizer with cached tabs that have missing or invalid UUIDs
- **THEN** new valid UUIDs are generated for affected tabs
- **AND** a warning is logged indicating which tabs were repaired
- **AND** the UI remains functional with repaired tabs
- **AND** unit stores are re-associated with the new tab IDs

#### Scenario: Unit configuration persistence

- **WHEN** user modifies unit tech base, armor, or equipment
- **THEN** changes are stored in the unit's tab state
- **AND** changes persist when navigating to other customizer tabs (Overview, Structure, Armor, etc.)
- **AND** changes persist across browser sessions via localStorage

#### Scenario: Tech base configuration persistence

- **WHEN** user sets tech base mode (Inner Sphere/Clan/Mixed)
- **AND** user configures per-component tech bases
- **THEN** all selections are preserved in the unit tab
- **AND** selections restore when returning to Overview tab

#### Scenario: Cross-tab state isolation

- **WHEN** multiple unit tabs are open
- **THEN** each tab maintains its own independent configuration state
- **AND** changes to one tab do not affect other tabs

### Requirement: Loading State

The system SHALL display loading indicator during initialization.

#### Scenario: Initial load

- **WHEN** MultiUnitProvider is initializing
- **THEN** centered Loading message appears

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

---

### Requirement: Unit Load Dialog

The system SHALL provide a dialog for loading existing units into tabs.

#### Scenario: Dialog display

- **WHEN** UnitLoadDialog opens
- **THEN** modal appears with search input at top
- **AND** filter options for tech base and weight class
- **AND** scrollable list of units below
- **AND** search and filter controls use the shared field border (hover brightens it), retaining their focus rings and 44px touch targets

#### Scenario: Default library name ordering

- **WHEN** the dialog sorts units by source and name
- **THEN** custom units retain priority over canonical units
- **AND** names within each source sort using a presentation key that ignores leading punctuation, quotes, and whitespace
- **AND** displayed names and the units passed to Load Unit remain unchanged

#### Scenario: Unit sources

- **WHEN** UnitLoadDialog renders list
- **THEN** canonical units from CanonicalUnitService are shown
- **AND** custom units from CustomUnitService are shown
- **AND** custom units are marked with "Custom" badge

#### Scenario: Search filtering

- **WHEN** user types in search input
- **THEN** list filters to matching chassis/variant names
- **AND** filtering is case-insensitive

#### Scenario: Filter selection

- **WHEN** user selects tech base filter (Inner Sphere/Clan/Mixed)
- **THEN** list shows only matching units
- **WHEN** user selects weight class filter (Light/Medium/Heavy/Assault)
- **THEN** list shows only matching tonnage range

#### Scenario: Unit selection and loading

- **WHEN** user clicks a unit in the list
- **THEN** unit is highlighted as selected
- **WHEN** user clicks Load button
- **THEN** selected unit opens in a new tab
- **AND** dialog closes
- **AND** new tab becomes active
- **AND** URL updates to new unit route

#### Scenario: Cancel loading

- **WHEN** user clicks Cancel or presses Escape
- **THEN** dialog closes without action

---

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
- **THEN** the result count or the reason the selected unit could not be opened occupies its own line above a full-width Load Unit button
- **AND** when no unit is selected, "Select a unit to load" is the button helper text, at 13px directly above the button
- **AND** the scrollable unit list has bottom padding so its last row can be fully revealed above the footer

#### Scenario: A selected unit cannot be opened

- **WHEN** the editor refuses a library selection or the entry fails to load
- **THEN** Add Unit SHALL keep the selection and searchable list available and show the reason once in an alert inside the dialog
- **AND** Load Unit SHALL reference that explanation through `aria-describedby`
- **AND** selection change, retry or closing the dialog SHALL clear the previous explanation
- **AND** a failed Quick Start outside the dialog SHALL still produce an error notification

`useUnitLoadFeedback.ts` selects where to report the result. `UnitLoadDialog.test.tsx` checks the accessible description and `customizer-library-open.spec.ts` checks that the alert is unobscured and a different unit can open.

### Requirement: Tab Navigation Resilience

The system SHALL maintain tab navigation functionality even when URL state is incomplete.

#### Scenario: Navigation from index page with active tab

- **WHEN** user is on `/customizer` (index page) without unit ID in URL
- **AND** an active tab exists in the tab manager store
- **THEN** clicking a customizer tab (Structure, Armor, etc.) navigates successfully
- **AND** the URL is updated to include the active unit's ID
- **AND** the selected tab content is displayed

#### Scenario: Navigation with no active tab

- **WHEN** user is on `/customizer` with no tabs open
- **AND** user attempts to switch customizer tabs
- **THEN** no navigation error occurs
- **AND** the empty state remains displayed

#### Scenario: Build status opens the tab that fixes an issue

- **WHEN** the player activates an issue's "Go to <tab>" button in the build status panel
- **THEN** the panel closes and the customizer navigates to that tab, and keyboard focus moves to the tab's panel (`tabpanel-<tabId>`, from `customizerPanelId`) once it is visible, retrying for up to 30 animation frames
- **AND** the tab named is the issue's first fixing tab (`getPrimaryFixTab`); when that is the issue's own category tab and issue-aware navigation is available, that navigation moves to the failing field and does its own focusing
- **AND** a readout warning such as running hot goes to its own tab the same way
- **AND** no button is offered when the panel has no navigation handler

**Source**: `src/components/customizer/shared/ValidationSummary.tsx`; `src/components/customizer/tabs/customizerTabPanel.ts` (`focusTabPanel`). The wording and layout of the panel are owned by `openspec/specs/unit-info-banner/spec.md`.

#### Scenario: URL sync on tab selection

- **WHEN** user selects a unit tab from the tab bar
- **THEN** the URL is updated to `/customizer/{unitId}/{tabId}`
- **AND** subsequent tab navigation uses the URL unit ID

### Requirement: Canonical Per-Type Tab Sets

The customizer SHALL render a locked, canonical set of tabs for each supported unit type. Tab sets differ by type and are defined in a `TabSpec` registry keyed by `UnitType`.

**Rationale**: Without a locked tab set, each construction proposal will invent its own UI, producing inconsistent UX across types and making later changes (armor diagrams, record sheet) impossible to align.

**Priority**: Critical

#### Scenario: Mech unit shows mech tab set

- **GIVEN** a BattleMech loaded in the customizer
- **WHEN** the customizer renders
- **THEN** the tab bar SHALL show exactly: Overview, Structure, Armor, Equipment, Critical Slots, Preview, Fluff

#### Scenario: Vehicle unit shows vehicle tab set

- **GIVEN** a combat vehicle loaded in the customizer
- **WHEN** the customizer renders
- **THEN** the tab bar SHALL show exactly: Overview, Structure, Armor, Turret, Equipment, Preview, Fluff

#### Scenario: Aerospace unit shows aerospace tab set

- **GIVEN** an aerospace fighter loaded
- **WHEN** the customizer renders
- **THEN** the tab bar SHALL show: Overview, Structure, Armor, Equipment, Velocity, Bombs, Preview, Fluff

#### Scenario: BattleArmor unit shows BA tab set

- **GIVEN** a BattleArmor squad loaded
- **WHEN** the customizer renders
- **THEN** the tab bar SHALL show: Overview, Chassis, Squad, Manipulators, Modular Weapons, AP Weapons, Jump/UMU, Preview, Fluff

#### Scenario: BattleArmor tabs hold real controls and state their limits

- **GIVEN** a BattleArmor squad loaded
- **WHEN** a tab other than Overview, Preview or Fluff is open
- **THEN** it SHALL offer controls that write the squad store: Squad has Squad Size (1-6), Armor/Trooper (with its weight-class maximum and an alert past it), the AP, Modular and Turret mount checkboxes, the equipment browser, and a per-item location select (Squad, Body, Left Arm, Right Arm, Turret) with Remove and Clear All; Manipulators has a left and right manipulator select; Jump/UMU has the movement section
- **AND** Modular Weapons and AP Weapons SHALL each offer one squad-wide mount checkbox and SHALL say what they cannot do: modular assignments are not supported individually, and AP assignments are listed read-only
- **AND** while equipment is assigned to the AP mount its checkbox SHALL stay on and disabled, with the hint "Existing assignments are read-only here. Remove them on the Squad tab before turning off the mount."
- **AND** the status bar BV SHALL read "Unavailable" in the warning state when the squad has no BV breakdown, and weight per trooper SHALL read "Unavailable" when it is not a finite number
- **AND** equipment names in these lists are projected for reading (`smallUnitEquipmentName`); the saved equipment id and name are not rewritten

#### Scenario: Infantry unit shows infantry tab set

- **GIVEN** an infantry platoon loaded
- **WHEN** the customizer renders
- **THEN** the tab bar SHALL show: Overview, Platoon, Primary Weapon, Secondary Weapons, Field Guns, Specialization, Preview, Fluff
- **AND** the controls of each tab and what they cannot edit are owned by the Customizer UI requirement of `openspec/specs/infantry-unit-system/spec.md`

#### Scenario: ProtoMech unit shows ProtoMech tab set

- **GIVEN** a ProtoMech point loaded
- **WHEN** the customizer renders
- **THEN** the tab bar SHALL show: Overview, Structure, Armor, Main Gun, Equipment, Preview, Fluff
- **AND** there SHALL be no Glider tab: MegaMekLab 62bf193 `PMMainUI` has none, and glider is the motive choice made on the Structure tab (the registry comment and `tabRegistry.canonical.test.ts` pin this)

---

### Requirement: Conditional Tab Visibility

A `TabSpec` MAY declare a `visibleWhen` predicate. The customizer SHALL hide tabs whose predicate returns `false` for the current unit state.

**Priority**: High

#### Scenario: Conventional fighter hides Bombs tab

- **GIVEN** an aerospace unit with `chassisType: 'conventional-fighter'`
- **WHEN** the tab bar renders
- **THEN** the Bombs tab SHALL NOT appear

#### Scenario: Only Foot and Motorized infantry show the Field Guns tab

- **GIVEN** an infantry platoon whose `infantryMotive` is Jump, MechanizedTracked, MechanizedWheeled, MechanizedHover or MechanizedVTOL
- **WHEN** the tab bar renders
- **THEN** the Field Guns tab SHALL NOT appear
- **AND** it SHALL appear for Foot and Motorized

#### Scenario: ProtoMech has no size-dependent tab

- **GIVEN** a ProtoMech of any weight class
- **WHEN** the tab bar renders
- **THEN** no ProtoMech tab declares a `visibleWhen` predicate, so the same seven tabs appear for every class

---

### Requirement: Shared Tab Implementations

The Fluff tab SHALL be a single shared implementation usable across all unit types,
because it is store-decoupled.

The Overview and Preview tabs SHALL NOT register a mech-store-coupled component
into a non-mech per-type tab set. Because the mech Overview and Preview components
hard-call the BattleMech store (`useUnitStore`), the tab registry SHALL register a
unit-type dispatcher (`OverviewTabForType`, `PreviewTabForType`) for the Overview
and Preview tab specs. Each dispatcher switches on the active `UnitType` and
renders the per-type component for that type; the BattleMech branch renders the
existing mech component unchanged.

The tab registry comment SHALL accurately describe this: Fluff is genuinely
shared; Overview and Preview are dispatched per type and are NOT a single shared
mech implementation reused across all unit types.

**Priority**: High

#### Scenario: Fluff data uniform across types

- **GIVEN** any unit type
- **WHEN** the Fluff tab renders
- **THEN** it SHALL present the same fluff fields (description, history,
  capabilities) regardless of unit type

#### Scenario: Registry does not register mech-coupled tabs for non-mech types

- **GIVEN** the `VEHICLE_TABS`, `AEROSPACE_TABS`, `BATTLE_ARMOR_TABS`,
  `INFANTRY_TABS`, and `PROTOMECH_TABS` tab sets
- **WHEN** the registry is enumerated
- **THEN** the Overview and Preview tab specs SHALL reference the per-type
  dispatcher components, not the mech-store-coupled `OverviewTab` / `PreviewTab`
- **AND** the registry comment SHALL NOT claim the Overview and Preview tabs reuse
  the mech implementation across all unit types

### Requirement: Per-Type Preview Wiring

Each per-type customizer SHALL render its Preview tab from a per-type preview component mounted inside that customizer's store context.
Each per-type preview component SHALL read state only from its own per-type store and SHALL build a unit object whose discriminated `unitType` matches the customizer's unit type, suitable for `RecordSheetService.extractData`. This applies to `VehicleCustomizer`, `AerospaceCustomizer`, `BattleArmorCustomizer`, `InfantryCustomizer`, and `ProtoMechCustomizer`.

**Rationale**: The crash shipped because no path mounted the Preview tab outside
the mech store provider. Per-type preview components mounted inside the matching
store context close the customizer→record-sheet seam left open by the Wave-1/2
templated-record-sheet work.

**Priority**: High

#### Scenario: Per-type preview mounts inside the matching store context

- **GIVEN** a non-mech customizer with its per-type store context provider
- **WHEN** the Preview tab is rendered
- **THEN** the per-type preview component SHALL mount inside that store context
- **AND** it SHALL read only that unit type's store
- **AND** rendering SHALL NOT throw a missing-provider error

#### Scenario: Per-type preview builds a correctly typed unit object

- **GIVEN** any non-mech customizer with a configured unit
- **WHEN** the per-type preview component builds its unit object
- **THEN** the unit object's discriminated `unitType` SHALL match the customizer's
  unit type (vehicle / aerospace / battlearmor / infantry / protomech)
- **AND** `RecordSheetService.extractData` SHALL accept the unit object without
  throwing `UnsupportedUnitTypeError`

---

### Requirement: Tab Dirty Tracking

The `useCustomizerTabs` hook SHALL track which tabs have pending (un-saved) field changes, expose this via a `dirtyTabs: Set<string>` selector, and display a visual marker on dirty tabs.

**Priority**: High

#### Scenario: Dirty marker appears on edit

- **GIVEN** a user editing the Armor tab
- **WHEN** any armor field is changed but not yet saved
- **THEN** the Armor tab label SHALL display a dirty marker (e.g., bullet or asterisk)

#### Scenario: Dirty marker clears on save

- **GIVEN** a dirty Armor tab
- **WHEN** the unit is saved
- **THEN** the dirty marker SHALL clear

---

### Requirement: Validation Error Markers

Tabs whose fields currently fail construction validation SHALL display an error marker distinguishable from the dirty marker.

**Priority**: Medium

#### Scenario: Error marker on validation failure

- **GIVEN** a vehicle where armor on Front location exceeds max
- **WHEN** the tab bar renders
- **THEN** the Armor tab label SHALL display a red dot or equivalent error indicator with an ARIA label naming the failing rule (`VAL-VEHICLE-ARMOR-MAX`)

