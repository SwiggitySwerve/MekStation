# Superheavy Mech System Specification

## Purpose

Defines the rules, data model, and UI behavior for Superheavy BattleMechs (105-200 tons). Superheavy mechs use a double-slot critical system where each critical entry can hold two single-crit items, require dedicated cockpit and gyro types, and have distinct BV calculation rules due to altered engine side-torso slot counts. Sources: TechManual pp. 48–53 (construction) and pp. 302–307 (BV2); MegaMek `Mek.java` (`addEquipment(etype, etype2, ...)` double slots), `Engine.java` (`getSideTorsoCriticalSlots()`, `getBVMultiplier()`), `MekBVCalculator.java` (superheavy explosive crit counting). Standard-mech construction, other mech configurations, the general BV2 algorithm and aerospace or vehicle superheavies are out of scope.

## Requirements

### Requirement: Superheavy Detection

The system SHALL classify any BattleMech with tonnage greater than 100 as a Superheavy Mech.

#### Scenario: Tonnage boundary

- **GIVEN** a BattleMech unit
- **WHEN** tonnage is 100 or less
- **THEN** the unit SHALL NOT be classified as superheavy
- **AND** standard mech rules SHALL apply

#### Scenario: Superheavy classification

- **GIVEN** a BattleMech unit
- **WHEN** tonnage is 105 or greater (up to 200)
- **THEN** the unit SHALL be classified as superheavy
- **AND** tonnage SHALL be a multiple of 5
- **AND** tonnage SHALL NOT exceed 200

#### Scenario: Detection utility

- **WHEN** determining superheavy status programmatically
- **THEN** a single canonical `isSuperHeavy(tonnage: number): boolean` function SHALL be used
- **AND** all tonnage-conditional code SHALL reference this function rather than ad-hoc comparisons

### Requirement: Double-Slot Critical System

Superheavy mechs SHALL use a double-slot critical system where each critical entry position can hold up to two single-crit items (ammo bins or single heat sinks).

#### Scenario: Entry count per location

- **GIVEN** a superheavy mech
- **WHEN** determining critical entry positions for a location
- **THEN** entry counts SHALL equal standard mech slot counts: Head 6, Center Torso 12, each Side Torso 12, each Arm 12, each Leg 6

#### Scenario: Equipment entry calculation

- **GIVEN** a piece of equipment requiring N critical slots
- **WHEN** determining how many critical entries it consumes on a superheavy
- **THEN** entries consumed SHALL equal ceil(N / 2): 1 or 2 crits → 1 entry, 3 → 2, 6 → 3, 7 → 4, 10 (AC/20) → 5
- **AND** the spare half of an odd-crit item's last entry SHALL NOT be pairable

#### Scenario: Double-slot pairing eligibility

- **GIVEN** a superheavy mech critical entry with a single-crit item already mounted
- **WHEN** attempting to pair a second item in the same entry
- **THEN** the second item SHALL only be allowed if it is a single-crit item
- **AND** the second item SHALL only be allowed if it is an ammo bin or single heat sink
- **AND** the second item SHALL NOT need to be the same type as the first item
- **AND** multi-crit equipment SHALL NOT be pairable

#### Scenario: Standard mech zero-cost

- **GIVEN** a standard mech (tonnage <= 100)
- **WHEN** constructing CritEntry data
- **THEN** isDoubleSlot SHALL be false
- **AND** secondary mount SHALL be undefined
- **AND** no behavioral change from current system SHALL occur

### Requirement: CritEntry Data Model

The system SHALL use a CritEntry composition type to wrap SlotContent for all mech types.

#### Scenario: CritEntry interface

- **WHEN** defining the CritEntry type
- **THEN** CritEntry SHALL have `index` (0-based, equal to `primary.index`), `primary: SlotContent` (always present), optional `secondary: SlotContent`, and `isDoubleSlot: boolean`
- **AND** `secondary` SHALL be set only when `isDoubleSlot` is true and SHALL hold only a single-crit ammo bin or single heat sink

#### Scenario: LocationData update

- **WHEN** defining LocationData
- **THEN** LocationData SHALL include an `entries: CritEntry[]` array as the canonical slot source
- **AND** LocationData SHALL include an `isSuperheavy: boolean` flag
- **AND** LocationData SHALL retain `slots: SlotContent[]` for backward compatibility during migration

#### Scenario: Equipment flattening utility

- **WHEN** any code needs to count all equipment across entries (BV scanning, tonnage accounting, validation)
- **THEN** a `flattenEntries(entries: CritEntry[]): SlotContent[]` utility SHALL be used
- **AND** the utility SHALL return both primary and secondary mounts from all entries
- **AND** consumers SHALL NOT iterate `entries[].primary` manually

### Requirement: Superheavy Construction Constraints

Superheavy mechs SHALL have specific construction constraints distinct from standard mechs.

#### Scenario: Cockpit type restriction

- **GIVEN** a mech with tonnage > 100
- **WHEN** validating cockpit configuration
- **THEN** cockpit type SHALL be SUPERHEAVY
- **AND** Standard, Small, Command Console, and other cockpit types SHALL NOT be valid

#### Scenario: Gyro type restriction

- **GIVEN** a mech with tonnage > 100
- **WHEN** validating gyro configuration
- **THEN** gyro type SHALL be SUPERHEAVY
- **AND** Standard, XL, Compact, and Heavy-Duty gyro types SHALL NOT be valid

#### Scenario: Tonnage range validation

- **WHEN** validating tonnage for a superheavy mech
- **THEN** valid tonnage range SHALL be 105 to 200 (inclusive)
- **AND** tonnage SHALL be a multiple of 5
- **AND** tonnage values 101-104 SHALL be invalid

#### Scenario: Engine rating limits

- **GIVEN** a superheavy mech
- **WHEN** selecting engine rating
- **THEN** engine rating SHALL follow standard formula (Tonnage x Walk MP)
- **AND** maximum engine rating of 400 SHALL still apply

#### Scenario: Auto-configuration on tonnage change

- **GIVEN** a user changes tonnage from standard range (20-100) to superheavy range (105-200)
- **WHEN** the tonnage value crosses the 100t boundary
- **THEN** cockpit type SHALL be automatically set to SUPERHEAVY
- **AND** gyro type SHALL be automatically set to SUPERHEAVY
- **AND** a warning banner SHALL be displayed about superheavy construction rules
- **AND** slot data SHALL migrate to CritEntry format; crossing back to 100 t or below SHALL strip secondary mounts and lift the cockpit/gyro restriction

### Requirement: Superheavy BV Calculation

BV calculations for superheavy mechs SHALL account for altered engine multipliers, double-slot ammo counting, and gyro type normalization.

#### Scenario: Superheavy engine BV multiplier

- **WHEN** calculating structure BV for a superheavy mech
- **THEN** the engine BV multiplier SHALL come from `getEngineBVMultiplier(engineType, isSuperHeavy)`, keyed on the actual side-torso critical count, never `ENGINE_BV_MULTIPLIERS` directly
- **AND** IS XL SHALL use 0.75 (2 side-torso crits instead of 3)
- **AND** Clan XL SHALL use 1.0 (1 instead of 2)
- **AND** IS XXL SHALL use 0.5 (3 instead of 6)
- **AND** Light SHALL use 1.0 (1 instead of 2)
- **AND** Standard and Compact SHALL retain 1.0
- **AND** changing engine type on a superheavy SHALL re-resolve the multiplier from this table
- **AND** the Omega SHP-4X (150 t, IS XL 300) SHALL reach BV 3001, matching MegaMek

#### Scenario: Standard engine multiplier unaffected

- **GIVEN** a standard mech (tonnage <= 100)
- **WHEN** calculating structure BV
- **THEN** engine BV multipliers SHALL remain unchanged from battle-value-system spec
- **AND** IS XL SHALL use 0.5
- **AND** Clan XL SHALL use 0.75

#### Scenario: Double-slot ammo BV counting

- **GIVEN** a superheavy mech with pipe-separated ammo entries (e.g., `"IS Gauss Ammo|IS Gauss Ammo"`)
- **WHEN** calculating ammo contribution to offensive BV
- **THEN** each pipe-separated entry SHALL be counted as two separate 1-ton ammo bins
- **AND** total ammo BV SHALL reflect both tons
- **AND** explosive penalty SHALL apply to both ammo bins independently

#### Scenario: Gyro BV multiplier normalization

- **WHEN** looking up gyro BV multiplier
- **THEN** input key SHALL be normalized (lowercase, underscores replaced with hyphens)
- **AND** `"HEAVY_DUTY"` SHALL match the `"heavy-duty"` multiplier entry (1.0)
- **AND** `"SUPERHEAVY"` SHALL match the `"superheavy"` multiplier entry (0.5)
- **AND** Superheavy gyro multiplier SHALL be 0.5

#### Scenario: Explosive penalty slot counting

- **GIVEN** a superheavy mech with explosive equipment
- **WHEN** calculating explosive BV penalties
- **THEN** penalty SHALL be based on actual critical slots (not ceil(N/2) entries)
- **AND** each slot of explosive equipment SHALL subtract from defensive BV per standard rules
- **AND** double-mounted ammo SHALL count both bins for penalty purposes

### Requirement: Structure Points

Superheavy mechs SHALL use a dedicated structure points table for tonnages 105-200.

#### Scenario: Structure points lookup

- **GIVEN** a superheavy mech of a specific tonnage
- **WHEN** looking up structure points
- **THEN** values SHALL be retrieved from `STRUCTURE_POINTS_TABLE` entries for 105-200 tons
- **AND** head structure SHALL be 4 (increased from standard 3)
- **AND** other locations SHALL scale with tonnage per the existing table

#### Scenario: Structure weight calculation

- **GIVEN** a superheavy mech
- **WHEN** calculating internal structure weight
- **THEN** structure weight SHALL equal tonnage / 5.0 (for standard structure)
- **AND** Endo Steel SHALL use tonnage / 10.0
- **AND** rounding rules SHALL follow standard construction rules

### Requirement: Customizer UI - Double-Slot Display

The customizer critical slots grid SHALL render superheavy double-slots with clear visual distinction.

#### Scenario: DoubleSlotRow rendering - single mount

- **GIVEN** a superheavy mech critical entry with only a primary mount
- **WHEN** rendering the entry in the critical slots grid
- **THEN** the primary equipment SHALL span the full row width
- **AND** a subtle visual indicator SHALL show the entry supports a second item
- **AND** the indicator SHALL only appear for single-crit equipment (ammo or heat sink)

#### Scenario: DoubleSlotRow rendering - paired mounts

- **GIVEN** a superheavy mech critical entry with both primary and secondary mounts
- **WHEN** rendering the entry in the critical slots grid
- **THEN** the row SHALL be visually split to show both items
- **AND** each item SHALL be independently identifiable
- **AND** each item SHALL show its equipment name

#### Scenario: DoubleSlotRow rendering - standard mech

- **GIVEN** a standard mech (not superheavy)
- **WHEN** rendering critical entries
- **THEN** standard SlotRow rendering SHALL be used
- **AND** no double-slot visual indicators SHALL appear

### Requirement: Customizer UI - Double-Slot Pairing

The customizer SHALL support pairing compatible single-crit items in superheavy double-slots via drag-and-drop and click-to-assign.

#### Scenario: Drag-and-drop pairing

- **GIVEN** a superheavy mech with a single-crit ammo bin in a critical entry
- **AND** user drags another single-crit ammo bin over that entry
- **WHEN** the dragged item is dropped on the occupied entry
- **THEN** the dropped item SHALL be mounted as the secondary item in that entry
- **AND** both items SHALL be visible in the double-slot row

#### Scenario: Click-to-assign pairing

- **GIVEN** a superheavy mech with a single-crit item selected in the equipment tray
- **AND** user clicks on an occupied critical entry containing a single-crit item
- **WHEN** both items are pairing-eligible (ammo or single heat sink)
- **THEN** the selected item SHALL be mounted as the secondary item
- **AND** the equipment selection SHALL be cleared

#### Scenario: Pairing rejection - multi-crit equipment

- **GIVEN** a superheavy mech critical entry occupied by a multi-crit weapon
- **WHEN** user attempts to pair another item in that entry
- **THEN** pairing SHALL be rejected
- **AND** the slot SHALL show standard occupied (red) drop indicator

#### Scenario: Assignable slot visual for pairable entries

- **GIVEN** a superheavy mech with single-crit equipment selected
- **WHEN** highlighting assignable slots in the critical grid
- **THEN** empty slots SHALL show green highlight (standard behavior)
- **AND** occupied-but-pairable slots SHALL show a distinct highlight (blue)
- **AND** occupied non-pairable slots SHALL NOT be highlighted

#### Scenario: Unpair context menu

- **GIVEN** a superheavy mech critical entry with both primary and secondary mounts
- **WHEN** user right-clicks on the entry
- **THEN** context menu SHALL show "Unpair" option
- **AND** "Unpair" SHALL remove only the secondary mount
- **AND** "Unassign" SHALL remove both mounts from the entry

### Requirement: Tonnage Selector Update

The StructureTab tonnage selector SHALL support the superheavy tonnage range with appropriate warnings.

#### Scenario: Extended tonnage range

- **WHEN** displaying the tonnage selector
- **THEN** valid values SHALL include 20-200 in increments of 5
- **AND** values 105-200 SHALL be visually distinguished as superheavy

#### Scenario: Superheavy warning banner

- **GIVEN** user selects a tonnage value greater than 100
- **WHEN** the tonnage crosses the superheavy boundary
- **THEN** an info banner SHALL appear explaining superheavy construction rules
- **AND** the banner SHALL mention: double-slot crits, required cockpit/gyro types

#### Scenario: Automatic cockpit/gyro adjustment

- **GIVEN** user changes tonnage from 100 to 105
- **WHEN** the tonnage transitions to superheavy range
- **THEN** cockpit type SHALL be automatically set to SUPERHEAVY
- **AND** gyro type SHALL be automatically set to SUPERHEAVY
- **AND** cockpit and gyro type selectors SHALL be locked to SUPERHEAVY

### Requirement: Data Loading - Pipe-Separated Crits

The unit loading layer SHALL parse pipe-separated critical slot entries into CritEntry primary and secondary mounts.

#### Scenario: Pipe-separated ammo parsing

- **GIVEN** a unit JSON file with a critical slot entry `"IS Gauss Ammo|IS Gauss Ammo"`
- **WHEN** loading the unit data
- **THEN** a CritEntry SHALL be created with:
  - primary: SlotContent with name `"IS Gauss Ammo"` and type `"equipment"`
  - secondary: SlotContent with name `"IS Gauss Ammo"` and type `"equipment"`
  - isDoubleSlot: true

#### Scenario: Non-piped entry parsing

- **GIVEN** a unit JSON file with a standard critical slot entry `"IS Medium Laser"`
- **WHEN** loading the unit data
- **THEN** a CritEntry SHALL be created with:
  - primary: SlotContent with name `"IS Medium Laser"` and type `"equipment"`
  - secondary: undefined
  - isDoubleSlot: false (or true if unit is superheavy, depending on location context)

#### Scenario: Equipment accounting from pipe entries

- **GIVEN** a superheavy unit with 4 pipe-separated ammo entries
- **WHEN** counting total ammo tonnage
- **THEN** total SHALL equal 8 tons (4 entries x 2 tons each)
- **AND** `flattenEntries()` SHALL return 8 SlotContent items for the ammo

### Requirement: Gyro Type Mapping

The system SHALL support SUPERHEAVY as a gyro type and normalize gyro type keys for BV lookup.

#### Scenario: Superheavy gyro type

- **WHEN** a unit has gyro type `SUPERHEAVY`
- **THEN** the gyro type SHALL be recognized as valid
- **AND** gyro BV multiplier SHALL be 0.5
- **AND** gyro weight calculation SHALL follow standard formula

#### Scenario: Key normalization

- **WHEN** looking up a gyro BV multiplier
- **THEN** the input key SHALL be lowercased
- **AND** underscores SHALL be replaced with hyphens
- **AND** `"HEAVY_DUTY"` SHALL resolve to multiplier 1.0
- **AND** `"SUPERHEAVY"` SHALL resolve to multiplier 0.5
- **AND** `"XL"` SHALL resolve to multiplier 0.5

#### Scenario: MTF conversion mapping

- **WHEN** converting MTF files to MekStation JSON format
- **THEN** the unit converter SHALL include `SUPERHEAVY` in the gyro type mapping
- **AND** converted unit files SHALL use the normalized gyro type key

### Requirement: Superheavy Validation Rules

The system SHALL provide validation rules specific to superheavy mech construction.

#### Scenario: Cockpit type validation

- **GIVEN** a mech with tonnage > 100
- **WHEN** running validation
- **THEN** a validation error SHALL be raised if cockpit type is not SUPERHEAVY
- **AND** error message SHALL state "Superheavy mechs (>100 tons) require a Superheavy cockpit (current: {cockpitType})"
- **AND** severity SHALL be ERROR

#### Scenario: Gyro type validation

- **GIVEN** a mech with tonnage > 100
- **WHEN** running validation
- **THEN** a validation error SHALL be raised if gyro type is not SUPERHEAVY
- **AND** error message SHALL state "Superheavy mechs (>100 tons) require a Superheavy gyro (current: {gyroType})"
- **AND** severity SHALL be ERROR

#### Scenario: Standard mech exclusion

- **GIVEN** a mech with tonnage <= 100
- **WHEN** running superheavy validation rules
- **THEN** all superheavy validation rules SHALL be skipped (canValidate returns false)

#### Scenario: Equipment slot overflow

- **GIVEN** a superheavy mech
- **WHEN** validating critical slot allocation
- **THEN** equipment crit entries SHALL be calculated using ceil(N/2)
- **AND** total entries per location SHALL NOT exceed location entry count
- **AND** overflow SHALL generate an ERROR: "Location {name} has {used}/{max} crit entries used; {equipment} requires {needed} entries"
