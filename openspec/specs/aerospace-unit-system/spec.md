# Aerospace Unit System Specification

## Purpose

The aerospace unit system defines the construction, state management, BLK format handling, validation, and customizer UI for aerospace fighters, conventional fighters, and small craft in MekStation. It enables users to create, configure, and validate aerospace units following BattleTech TechManual rules (TechManual pp. 197–224; Total Warfare pp. 77–106; Strategic Operations for small craft). Aerospace combat, DropShip/JumpShip/WarShip/Space Station construction, aerospace record sheets and campaign operations are out of scope.

Unit types: aerospace fighters (ASF) are fusion-powered, 5–100 t; conventional fighters share the structural model with non-fusion engines; small craft are 100–200 t with crew, cargo and passengers and use side arcs instead of wings. Equipment mounts in the Nose, Left Wing, Right Wing or Aft arc or the internal Fuselage. OmniFighters carry pod-mounted equipment.

## Requirements

### Requirement: Unit Type Classification

The system SHALL support three aerospace unit types: Aerospace Fighter, Conventional Fighter, and Small Craft, each with distinct interfaces extending a common `IAerospaceUnit` base.

#### Scenario: Creating an Aerospace Fighter

**GIVEN** a user initiates creation of a new aerospace unit
**WHEN** the unit type is set to `UnitType.AEROSPACE`
**THEN** the system SHALL create an `IAerospace` instance
**AND** the motion type SHALL be `AerospaceMotionType.AERODYNE`
**AND** the unit SHALL have `armorByArc` with nose, leftWing, rightWing, and aft fields
**AND** the unit SHALL support `IAerospaceMountedEquipment` for equipment

#### Scenario: Creating a Conventional Fighter

**GIVEN** a user initiates creation of a conventional fighter
**WHEN** the unit type is set to `UnitType.CONVENTIONAL_FIGHTER`
**THEN** the system SHALL create an `IConventionalFighter` instance
**AND** the motion type SHALL be `AerospaceMotionType.AERODYNE`
**AND** the unit SHALL have a `conventionalEngineType` field (ICE, Fuel Cell, Electric, MagLev, Solar, Fission, Fusion)

#### Scenario: Creating a Small Craft

**GIVEN** a user initiates creation of a small craft
**WHEN** the unit type is set to `UnitType.SMALL_CRAFT`
**THEN** the system SHALL create an `ISmallCraft` instance
**AND** the motion type MAY be either `AERODYNE` or `SPHEROID`
**AND** the unit SHALL have `armorByArc` with nose, leftSide, rightSide, and aft fields
**AND** the unit SHALL track crew, passengers, cargoCapacity, escapePods, and lifeBoats

### Requirement: Tonnage and Weight Class

The system SHALL enforce tonnage ranges and derive weight classes for aerospace units.

#### Scenario: Valid ASF tonnage range

**GIVEN** an aerospace fighter
**WHEN** setting tonnage
**THEN** tonnage MUST be between 5 and 100 tons inclusive
**AND** tonnage SHALL be selectable in 5-ton increments (5, 10, 15, ... 100)

#### Scenario: Weight class derivation for aerospace and conventional fighters

**GIVEN** an aerospace fighter or conventional fighter in the customizer store, BLK handler, status bar, index mapper, or catalog converter
**WHEN** weight class is derived from tonnage
**THEN** all readers SHALL use the single pinned owner (`EntityWeightClass.java:100,312-318` at `megamek@48fcb2f64`, `ASFWeightLimits = {0, 45, 70, 100}`):

- Light: tonnage ≤ 45
- Medium: 45 < tonnage ≤ 70
- Heavy: tonnage > 70 (Assault does not exist for aerospace or conventional fighters)

#### Scenario: Weight class derivation for fixed-wing support aircraft

**GIVEN** a fixed-wing support aircraft (`FixedWingSupport`)
**WHEN** weight class is derived from tonnage
**THEN** weight class SHALL follow `EntityWeightClass.java:76,92-93,302-309` at `megamek@48fcb2f64`:

- Small Support Vehicle (`SMALL_SUPPORT`): tonnage < 5
- Medium Support Vehicle (`MEDIUM_SUPPORT`): 5 ≤ tonnage ≤ 100
- Large Support Vehicle (`LARGE_SUPPORT`): tonnage > 100

#### Scenario: Weight class derivation for small craft

**GIVEN** a small craft (`SmallCraft`) of any tonnage
**WHEN** weight class is derived
**THEN** weight class SHALL always be Small Craft (`SMALL_CRAFT`, `EntityWeightClass.WEIGHT_SMALL_CRAFT` at `megamek@48fcb2f64:310-311`)

#### Scenario: Tonnage change recalculates engine rating

**GIVEN** an aerospace fighter with safe thrust T
**WHEN** tonnage is changed to a new value N
**THEN** engine rating SHALL be recalculated as N × T
**AND** engine rating SHALL be clamped to range [10, 400]
**AND** structural integrity SHALL be recalculated as ceil(N / 10)

### Requirement: Engine and Thrust Configuration

The system SHALL support engine type selection and thrust-based movement for aerospace fighters.

#### Scenario: Engine type selection

**GIVEN** an aerospace fighter in the customizer
**WHEN** selecting an engine type
**THEN** the following engine types SHALL be available: Standard Fusion, XL Engine (IS), XL Engine (Clan), Light Engine, Compact Engine

#### Scenario: Safe thrust determines engine rating

**GIVEN** an aerospace fighter with tonnage T
**WHEN** safe thrust is set to value S
**THEN** engine rating SHALL equal T × S
**AND** max thrust SHALL equal ceil(S × 1.5)

#### Scenario: Engine rating determines safe thrust

**GIVEN** an aerospace fighter with tonnage T
**WHEN** engine rating is set to value R
**THEN** safe thrust SHALL equal floor(R / T)
**AND** max thrust SHALL equal ceil(safe thrust × 1.5)

#### Scenario: Safe thrust bounds

**GIVEN** an aerospace fighter in the customizer UI
**WHEN** adjusting safe thrust via stepper controls
**THEN** safe thrust MUST be at least 1
**AND** safe thrust MUST NOT exceed 12

#### Scenario: Default thrust by tonnage

**GIVEN** a newly created aerospace fighter
**WHEN** tonnage is set
**THEN** default safe thrust SHALL be:

- 6 for tonnage ≤ 30
- 5 for tonnage 31–60
- 4 for tonnage > 60

### Requirement: Fuel Management

The system SHALL track fuel points for aerospace fighters.

#### Scenario: Fuel input

**GIVEN** an aerospace fighter in the customizer
**WHEN** setting fuel points
**THEN** fuel MUST be non-negative (≥ 0)
**AND** the UI SHALL allow input up to tonnage × 10

#### Scenario: Default fuel

**GIVEN** a newly created aerospace fighter with tonnage T
**WHEN** default state is generated
**THEN** default fuel SHALL be T × 5 fuel points

#### Scenario: Low fuel warning during BLK parsing

**GIVEN** a BLK document being parsed
**WHEN** fuel is less than 80 points
**THEN** the parser SHALL emit a warning: "Low fuel capacity may limit operational range"

### Requirement: Structural Integrity

The system SHALL track structural integrity for aerospace fighters.

#### Scenario: SI minimum

**GIVEN** an aerospace fighter
**WHEN** setting structural integrity
**THEN** SI MUST be at least 1

#### Scenario: Default SI

**GIVEN** a newly created aerospace fighter with tonnage T
**WHEN** default state is generated
**THEN** default SI SHALL be ceil(T / 10)

### Requirement: Cockpit Configuration

The system SHALL support multiple cockpit types for aerospace fighters.

#### Scenario: Available cockpit types

**GIVEN** an aerospace fighter in the customizer
**WHEN** selecting a cockpit type
**THEN** the following types SHALL be available: Standard, Small, Primitive, Command Console

#### Scenario: BLK cockpit type parsing

**GIVEN** a BLK document with a cockpit type code
**WHEN** parsing the cockpit type
**THEN** code 0 (or absent) SHALL map to Standard
**AND** code 1 SHALL map to Small
**AND** code 2 SHALL map to Primitive
**AND** code 3 SHALL map to Command Console

#### Scenario: Cockpit special options

**GIVEN** an aerospace fighter in the customizer
**WHEN** configuring cockpit options
**THEN** the system SHALL provide toggles for Reinforced Cockpit and Ejection Seat
**AND** Ejection Seat SHALL default to true for new fighters

### Requirement: Heat Sink Management

The system SHALL track heat sinks and heat dissipation for aerospace fighters.

#### Scenario: Heat sink count

**GIVEN** an aerospace fighter in the customizer
**WHEN** adjusting heat sinks
**THEN** heat sink count MUST be non-negative (≥ 0)
**AND** default count SHALL be 10 for new fighters

#### Scenario: Double heat sinks

**GIVEN** an aerospace fighter with N heat sinks
**WHEN** double heat sinks is enabled
**THEN** heat dissipation SHALL be N × 2
**AND** the status bar SHALL display "DHS" label

#### Scenario: Single heat sinks

**GIVEN** an aerospace fighter with N heat sinks
**WHEN** double heat sinks is disabled
**THEN** heat dissipation SHALL be N × 1
**AND** the status bar SHALL display "SHS" label

### Requirement: Bomb Bay Support

The system SHALL support bomb bay configuration for aerospace fighters.

#### Scenario: Enabling bomb bay

**GIVEN** an aerospace fighter in the customizer
**WHEN** the bomb bay checkbox is enabled
**THEN** the system SHALL display a bomb capacity input
**AND** bomb capacity SHALL accept values from 0 to tonnage / 2

#### Scenario: Disabling bomb bay

**GIVEN** an aerospace fighter with bomb bay enabled
**WHEN** bomb bay is disabled
**THEN** bomb capacity SHALL be reset to 0

#### Scenario: BLK bomb bay detection

**GIVEN** a BLK document
**WHEN** parsing for bomb bay capability
**THEN** the parser SHALL check equipment names for "bomb" substring (case-insensitive)
**AND** the parser SHALL check raw tags for "bombbay" key
**AND** bomb capacity SHALL be floor(tonnage × 0.1) when detected

### Requirement: Aerospace BV Breakdown on Unit State

Every `IAerospaceUnit` SHALL carry an `IAerospaceBVBreakdown`.

#### Scenario: Breakdown shape

- **GIVEN** an aerospace unit after construction completes
- **WHEN** BV is computed
- **THEN** `unit.bvBreakdown` SHALL contain at minimum `defensive`, `offensive`, `pilotMultiplier`, `arcContributions`, `final`

#### Scenario: Arc contributions exposed

- **GIVEN** an ASF with 200 BV in Nose, 100 BV in each Wing, 50 in Aft
- **WHEN** arc contributions are computed
- **THEN** the breakdown SHALL include per-arc percentage and weighted BV
- **AND** the status bar SHALL display the primary-arc label

### Requirement: Aerospace BV Parity Harness

The validation tooling SHALL produce an aerospace BV parity report.

#### Scenario: Validator output

- **WHEN** the aerospace BV validator runs
- **THEN** it SHALL emit `validation-output/aerospace-bv-validation-report.json`
- **AND** the report SHALL list each fighter with `computedBV`, `mulBV`, `delta`, `deltaPct`

### Requirement: Aerospace Combat State

Aerospace units SHALL carry a combat state struct updated by the combat engine.

#### Scenario: Combat state shape

- **GIVEN** any `IAerospaceUnit`
- **WHEN** combat begins
- **THEN** `unit.combatState.state` SHALL contain `currentSI`, `armorByArc`, `heat`, `fuelRemaining`, `controlRollsFailed`, `thrustPenalty`, `offMap`, `offMapReturnTurn`

#### Scenario: SI capped by max

- **GIVEN** an ASF with construction SI 6 that takes negative-damage events (e.g., repair mid-combat, future)
- **WHEN** SI changes
- **THEN** `currentSI` SHALL never exceed the unit's construction SI

### Requirement: BLK Parsing

The system SHALL parse aerospace fighters from BLK format documents via the `AerospaceUnitHandler`.

#### Scenario: Parsing a standard heavy fighter

**GIVEN** a BLK document with unitType "Aero" and mappedUnitType AEROSPACE
**WHEN** the document is parsed
**THEN** the handler SHALL extract:

- Identity: chassis, model, year, tonnage
- Movement: safeThrust from `document.safeThrust`, maxThrust = ceil(safeThrust × 1.5)
- Fuel: from `document.fuel`
- Structure: structuralIntegrity from `document.structuralIntegrity`
- Heat sinks: from `document.heatsinks` (default 10), type from `document.sinkType`
- Armor: parsed as array [nose, leftWing, rightWing, aft] from `document.armor`
- Equipment: parsed from `document.equipmentByLocation` with location normalization
- Cockpit: type code from `document.cockpitType`
- Special features: from `document.rawTags`

#### Scenario: Location string normalization

**GIVEN** equipment location strings from a BLK document
**WHEN** normalizing to `AerospaceLocation` enum values
**THEN** the following mappings SHALL apply:

- "nose", "nose equipment" → NOSE
- "left wing", "left wing equipment" → LEFT_WING
- "right wing", "right wing equipment" → RIGHT_WING
- "aft", "aft equipment" → AFT
- "fuselage", "fuselage equipment" → FUSELAGE
- "wings", "wings equipment" → LEFT_WING (generic mapping)
- Any unrecognized location → FUSELAGE (fallback)

#### Scenario: Equipment mount ID generation

**GIVEN** equipment items parsed from BLK
**WHEN** creating mounted equipment instances
**THEN** each mount SHALL receive a sequential ID in format `mount-{N}` starting from 0

### Requirement: BLK Serialization

The system SHALL serialize aerospace units to the standard format.

#### Scenario: Serialization output

**GIVEN** an aerospace fighter
**WHEN** serialized
**THEN** the output SHALL include `configuration: "Aerodyne"` and `rulesLevel` as string

#### Scenario: Deserialization not yet implemented

**GIVEN** a serialized aerospace unit
**WHEN** deserialization is attempted
**THEN** the system SHALL return a failure result with message: "Aerospace deserialization not yet implemented"

### Requirement: Tabbed Interface

The aerospace customizer SHALL provide a tabbed interface with three tabs: Structure, Armor, and Equipment.

#### Scenario: Default tab

**GIVEN** the aerospace customizer is opened
**WHEN** no initial tab is specified
**THEN** the Structure tab SHALL be displayed by default

#### Scenario: Tab definitions

**GIVEN** the aerospace customizer tab bar
**WHEN** rendered
**THEN** the following tabs SHALL be available:

- "Structure & Engine" (short: "Structure")
- "Armor Configuration" (short: "Armor")
- "Weapons & Equipment" (short: "Equipment")

#### Scenario: Read-only mode

**GIVEN** the aerospace customizer in read-only mode
**WHEN** any tab is displayed
**THEN** all input controls SHALL be disabled
**AND** the equipment tab SHALL display a notice: "This aerospace fighter is in read-only mode. Changes cannot be made."

### Requirement: Structure Tab

The Structure tab SHALL allow configuration of chassis, engine, thrust, cockpit, heat sinks, and special features.

#### Scenario: Structure tab sections

**GIVEN** the Structure tab is active
**WHEN** rendered
**THEN** it SHALL display four sections:

1. Chassis: tonnage select, tech base display (read-only), OmniFighter toggle
2. Engine & Movement: engine type select, safe thrust stepper (with max thrust display), engine rating display (read-only, calculated), fuel points input
3. Structure & Cockpit: structural integrity stepper, cockpit type select, reinforced cockpit toggle, ejection seat toggle
4. Heat Management & Special: heat sink stepper, double heat sinks toggle (with dissipation display), bomb bay toggle, bomb capacity input (shown only when bomb bay enabled)

### Requirement: Armor Tab

The Armor tab SHALL allow configuration of armor type, tonnage, and per-arc allocation.

#### Scenario: Armor configuration section

**GIVEN** the Armor tab is active
**WHEN** rendered
**THEN** it SHALL display: armor type select, armor tonnage input (step 0.5), points summary (available, allocated, unallocated, points/ton), and action buttons (Auto-Allocate, Maximize, Clear)

#### Scenario: Arc allocation

**GIVEN** the Armor tab
**WHEN** the arc allocation section is rendered
**THEN** it SHALL display sliders and numeric inputs for Nose, Left Wing, Right Wing, and Aft
**AND** each arc input SHALL be clamped to [0, maxArcArmor]

#### Scenario: Armor type options

**GIVEN** the armor type select
**WHEN** rendered
**THEN** the following options SHALL be available: Standard, Ferro-Fibrous (IS), Ferro-Fibrous (Clan), Light Ferro-Fibrous, Heavy Ferro-Fibrous, Stealth

#### Scenario: Armor diagram

**GIVEN** the Armor tab
**WHEN** rendered
**THEN** a simple text-based armor diagram SHALL display Nose, Left Wing, Right Wing, and Aft values in a spatial layout

### Requirement: Equipment Tab

The Equipment tab SHALL allow browsing, adding, and managing equipment by firing arc.

#### Scenario: Equipment browser

**GIVEN** the Equipment tab is active
**WHEN** rendered
**THEN** it SHALL display an equipment browser for adding new items
**AND** new equipment SHALL default to the NOSE arc

#### Scenario: Mounted equipment list

**GIVEN** equipment has been added to the aerospace unit
**WHEN** the mounted equipment section is rendered
**THEN** each item SHALL display: name, arc selector (Nose, Left Wing, Right Wing, Aft, Fuselage), and a remove button
**AND** a "Clear All" button SHALL appear when equipment exists

#### Scenario: Arc reassignment

**GIVEN** a mounted equipment item
**WHEN** the user changes the arc selector
**THEN** the equipment's firing arc SHALL be updated immediately

### Requirement: Fighter Diagram Sidebar

The aerospace customizer SHALL display a fighter overview diagram in a sidebar on large screens.

#### Scenario: Diagram display

**GIVEN** the aerospace customizer on a large screen (≥ lg breakpoint)
**WHEN** rendered
**THEN** a sidebar SHALL display an SVG top-down fighter diagram with:

- Fuselage body shape
- Left and right wing shapes
- Nose cone indicator
- Engine exhaust indicators
- Armor values overlaid per arc with color-coding (cyan > 75%, green > 50%, amber > 25%, red ≤ 25%)
- Structural Integrity displayed at center
- Thrust display in header ("Aerospace Fighter • {safe}/{max} Thrust")

#### Scenario: Compact diagram mode

**GIVEN** the diagram component with `compact=true`
**WHEN** rendered
**THEN** it SHALL display a minimal 3×3 grid with only armor values per arc

### Requirement: Status Bar

The aerospace customizer SHALL display a persistent status bar showing key statistics.

#### Scenario: Status bar items

**GIVEN** the aerospace customizer
**WHEN** the status bar is rendered
**THEN** it SHALL display: Tonnage (with derived weight class from the single owner), Weight Free (with percentage), Thrust (safe/max), Fuel (points), SI, Armor (with unallocated indicator), Heat (with DHS/SHS label), Equipment count

#### Scenario: Status indicators

**GIVEN** the status bar
**WHEN** weight or armor values change
**THEN** Weight Free SHALL show: error (red) if negative, success (green) if zero, normal (white) otherwise
**AND** Armor SHALL show: error (red) if over-allocated, warning (amber) if under-allocated, success (green) if fully allocated

#### Scenario: Compact status bar

**GIVEN** the status bar with `compact=true`
**WHEN** rendered
**THEN** it SHALL display a single-line summary: "{tonnage}t · {weightClass} | {safe}/{max} Thrust | {fuel} Fuel | {armor} armor | {remaining}t free"

### Requirement: Zustand Store Architecture

The aerospace state SHALL be managed via isolated Zustand stores with one store instance per aerospace unit.

#### Scenario: Store creation

**GIVEN** a new aerospace unit
**WHEN** a store is created via `createAerospaceStore(initialState)`
**THEN** the store SHALL be a Zustand store with persist middleware
**AND** persistence key SHALL be `megamek-aerospace-{id}`
**AND** persistence SHALL use `clientSafeStorage` for SSR compatibility
**AND** hydration SHALL be skipped initially (`skipHydration: true`)

#### Scenario: Store partialize

**GIVEN** a persisted aerospace store
**WHEN** serializing state
**THEN** only state properties SHALL be persisted (not action functions)
**AND** every state field listed under State Defaults and Constraints SHALL be included

#### Scenario: React context

**GIVEN** an aerospace customizer component tree
**WHEN** accessing the store
**THEN** the `AerospaceStoreContext` SHALL provide the store instance
**AND** `useAerospaceStore(selector)` SHALL select state from context
**AND** accessing the store outside a provider SHALL throw: "useAerospaceStore must be used within an AerospaceStoreProvider"

#### Scenario: Modification tracking

**GIVEN** any state mutation action
**WHEN** the action completes
**THEN** `isModified` SHALL be set to `true`
**AND** `lastModifiedAt` SHALL be set to `Date.now()`

## Reference Data

### State Defaults and Constraints

`createDefaultAerospaceState` produces: `chassis` = first word of name, `model` = the remainder, `mulId` `"-1"` (custom), `year` 3025, `rulesLevel` STANDARD, `motionType` AERODYNE, `isOmni` false, `engineType` STANDARD, `engineRating` tonnage × safe thrust, `fuel` tonnage × 5, `structuralIntegrity` ceil(tonnage / 10), `cockpitType` STANDARD, `heatSinks` 10, `doubleHeatSinks` false, `armorType` STANDARD, `armorTonnage` 0, all arc allocations 0, `hasBombBay` false, `bombCapacity` 0, `hasReinforcedCockpit` false, `hasEjectionSeat` true, `equipment` [], `isModified` true, `createdAt`/`lastModifiedAt` `Date.now()`.

- `weightClass` and `maxThrust` are derived and never set directly; `techBase` is fixed at creation and read-only in the customizer.
- The store clamps `fuel` and `heatSinks` with `Math.max(0, …)` and SI with `Math.max(1, …)`; recalculated engine rating is clamped to [10, 400].
- `setChassis`/`setModel` recompute `name` as `"{chassis} {model}"`.
- A tonnage change keeps the safe thrust and does not clear equipment.
- `IAerospaceUnit` carries `motionType`, `movement {safeThrust, maxThrust}`, `fuel`, `structuralIntegrity`, `heatSinks`, `heatSinkType` (0 single, 1 double), `engineType`, `armorType`, `armor[]`, `totalArmorPoints`. Enums: `AerospaceMotionType` Aerodyne/Spheroid; `AerospaceCockpitType` Standard/Small/Primitive/Command Console; `AerospaceLocation` Nose/Left Wing/Right Wing/Aft/Fuselage. Mounted equipment carries `id`, `equipmentId`, `name`, `location`, optional `linkedAmmoId`.

### Armor Formulas

- Auto-allocation: `total = floor(armorTonnage × pointsPerTon)` (Standard 16); nose `floor(total × 0.35)`, each wing `floor(total × 0.25)`, aft `floor(total × 0.15)`. Zero tonnage allocates zero everywhere. Example: 10 t Standard → 56 / 40 / 40 / 24.
- Arc maximum: `base = floor(tonnage × 0.8)`; nose `floor(base × 0.35)`, each wing `floor(base × 0.25)`, aft `floor(base × 0.15)`. Example: 50 t → 14 / 10 / 10 / 6.

### Handler Estimates

The BLK handler uses simplified figures, not construction-exact values:

- Weight = `safeThrust × tonnage × 0.05` + `tonnage × 0.1` + `totalArmorPoints / 16` + `max(0, heatSinks − 10)` + `fuel / 200` + 3 (cockpit).
- BV = `round(((totalArmorPoints × 2) + (SI × 10)) × (1 + (safeThrust − 5) × 0.05))`. Example: 96 armor, SI 8, thrust 5 → 272.

### Validation Rules

[Aerospace category validation](../unit-validation-framework/spec.md#requirement-aerospace-category-validation-rules) owns engine (VAL-AERO-001), thrust (VAL-AERO-002), structural integrity (VAL-AERO-003) and fuel (VAL-AERO-004).

| ID / level      | Rule                                                                                       | Severity                                              | Message                                                                     | Applies to                     |
| --------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------ |
| AERO-THRUST-001 | thrust / weight ≥ 0.1; fix by raising thrust to ceil(0.1 × weight)                          | Error < 0.1; Warning < 0.15                           | `Thrust/weight ratio too low: {ratio} (minimum: 0.1)`                       | ASF, conventional fighter      |
| AERO-FUEL-001   | Fuel ≥ ceil(weight × 0.2 × 80) points; fix by adding ceil((minimum − actual) / 80) t        | Error below minimum; Warning below 1.25 × minimum     | `Fuel capacity too low: {actual} (minimum: {minimum} points)`               | ASF, conventional fighter      |
| AERO-FUEL-002   | Fuel ≤ the unit's defined maximum                                                          | Error                                                 | `Fuel capacity exceeds maximum: {actual} > {maximum}`                       | All aerospace                  |
| AERO-ARC-001    | Every weapon has arc nose, left-wing, right-wing or aft                                    | Error; Info when no weapons                           | `Weapon "{name}" has no arc assignment` / `Weapon "{name}" has invalid arc: {arc}` | All aerospace           |
| AERO-ARC-002    | Rear-arc weapons ≤ 1 (≤ 50 t), 2 (≤ 75 t), 3 (≤ 100 t)                                      | Error over; Warning at capacity                       | `Too many rear-arc weapons: {count} (max: {max} for {tonnage} ton unit)`    | ASF, conventional fighter      |
| Handler         | Fighter tonnage 5–100                                                                      | Error                                                 | `Aerospace fighter tonnage must be at least 5 tons` / `Aerospace fighter tonnage cannot exceed 100 tons` | ASF |
| Handler         | At least 10 heat sinks                                                                     | Error                                                 | `Aerospace fighters must have at least 10 heat sinks`                       | ASF                            |
| Handler         | Largest arc armor ≤ 3 × smallest                                                           | Warning                                               | `Armor distribution is highly unbalanced`                                   | ASF                            |

### Tech Base

- Inner Sphere options: engines Standard Fusion, XL (IS), Light, Compact; armor Standard, Ferro-Fibrous (IS), Light Ferro-Fibrous, Heavy Ferro-Fibrous, Stealth.
- Clan options: engines Standard Fusion, XL (Clan); armor Standard, Ferro-Fibrous (Clan). Clan XL uses fewer slots than IS XL; Clan Ferro-Fibrous gives 19.2 points/ton vs IS 17.92.
- Mixed units show both option sets.
- BLK type strings containing "clan" without "mixed" parse as Clan, otherwise Inner Sphere. Rules level keywords: "level 1"/"introductory" → Introductory, "level 2"/"standard" → Standard, "level 3"/"advanced" → Advanced, "level 4"/"experimental" → Experimental.
- Missing BLK fields default to safeThrust 0, fuel 0, heatsinks 10, cockpit Standard, ejection seat true.
