# equipment-services Specification

## Purpose

Provides services for equipment lookup, filtering, and variable property calculations. Uses a data-driven formula registry to calculate weight, slots, cost, and damage for variable equipment like Targeting Computers, MASC, and physical weapons.

## Requirements

### Requirement: Equipment Lookup by ID

The system SHALL retrieve equipment by unique identifier.

#### Scenario: Get existing equipment

- **GIVEN** equipment with ID "weapon-er-large-laser-is" exists
- **WHEN** EquipmentLookupService.getById("weapon-er-large-laser-is") is called
- **THEN** return the complete IEquipmentItem

#### Scenario: Equipment not found

- **GIVEN** no equipment with the given ID
- **WHEN** getById("nonexistent") is called
- **THEN** return undefined

### Requirement: Equipment Lookup by Category

The system SHALL retrieve all equipment in a given category.

#### Scenario: Get energy weapons

- **GIVEN** multiple energy weapons exist
- **WHEN** getByCategory(EquipmentCategory.ENERGY_WEAPON) is called
- **THEN** return array of all energy weapon equipment items

#### Scenario: Empty category

- **GIVEN** no equipment in a category
- **WHEN** getByCategory(emptyCategory) is called
- **THEN** return empty array

### Requirement: Equipment Lookup by Tech Base

The system SHALL retrieve equipment compatible with a tech base.

#### Scenario: Get Clan equipment

- **GIVEN** equipment with various tech bases
- **WHEN** getByTechBase(TechBase.CLAN) is called
- **THEN** return only equipment with Clan tech base

#### Scenario: Get Inner Sphere equipment

- **GIVEN** equipment with various tech bases
- **WHEN** getByTechBase(TechBase.INNER_SPHERE) is called
- **THEN** return only equipment with Inner Sphere tech base

### Requirement: Equipment Lookup by Era

The system SHALL retrieve equipment available in a given year.

#### Scenario: Get 3050 equipment

- **GIVEN** equipment with various introduction years
- **WHEN** getByEra(3050) is called
- **THEN** return only equipment with introductionYear <= 3050

#### Scenario: Extinct equipment excluded

- **GIVEN** equipment that went extinct before the target year
- **WHEN** getByEra(year) is called
- **THEN** exclude equipment where extinctionYear < year AND reintroductionYear > year

### Requirement: Equipment Name Search

The system SHALL search equipment by name substring.

#### Scenario: Search by name

- **GIVEN** equipment named "ER Large Laser" and "Large Laser"
- **WHEN** search("Large Laser") is called
- **THEN** return both matching equipment items

#### Scenario: Case insensitive search

- **GIVEN** equipment named "ER Large Laser"
- **WHEN** search("er large") is called
- **THEN** return the matching equipment

#### Scenario: No matches

- **GIVEN** no equipment matching the query
- **WHEN** search("xyznonexistent") is called
- **THEN** return empty array

### Requirement: Combined Equipment Filter

The system SHALL filter equipment by multiple criteria simultaneously.

#### Scenario: Filter by tech base and category

- **GIVEN** equipment with various tech bases and categories
- **WHEN** query({ techBase: TechBase.CLAN, category: EquipmentCategory.ENERGY_WEAPON }) is called
- **THEN** return only Clan energy weapons

#### Scenario: Filter by era and tech base

- **GIVEN** equipment with various introduction years
- **WHEN** query({ techBase: TechBase.INNER_SPHERE, year: 3025 }) is called
- **THEN** return only Inner Sphere equipment available in 3025

#### Scenario: Filter with name search

- **GIVEN** equipment matching "laser"
- **WHEN** query({ nameQuery: "laser", techBase: TechBase.CLAN }) is called
- **THEN** return only Clan equipment with "laser" in the name

#### Scenario: All filters combined

- **GIVEN** diverse equipment database
- **WHEN** query({ category: EquipmentCategory.MISSILE_WEAPON, techBase: TechBase.INNER_SPHERE, year: 3050, nameQuery: "LRM" }) is called
- **THEN** return only IS LRM weapons available in 3050

### Requirement: Get All Weapons

The system SHALL provide access to all weapon definitions.

#### Scenario: Get all weapons

- **WHEN** getAllWeapons() is called
- **THEN** return array of all IWeapon objects
- **AND** include energy, ballistic, missile, artillery, and capital weapons

### Requirement: Get All Ammunition

The system SHALL provide access to all ammunition definitions.

#### Scenario: Get all ammunition

- **WHEN** getAllAmmunition() is called
- **THEN** return array of all IAmmunition objects

### Requirement: Variable Equipment Property Calculation

The system SHALL calculate properties for equipment whose values depend on mech context, using the formula registry and evaluator.

#### Scenario: Calculate Targeting Computer weight

- **GIVEN** a mech with 10 tons of direct-fire weapons
- **WHEN** calculateProperties("targeting-computer-is", context) is called
- **THEN** look up formulas in registry
- **AND** evaluate weight formula: ceil(10 / 4) = 3 tons
- **AND** evaluate slots formula: EQUALS_WEIGHT = 3
- **AND** evaluate cost formula: 3 × 10000 = 30000
- **AND** return { weight: 3, criticalSlots: 3, cost: 30000 }

#### Scenario: Calculate MASC weight

- **GIVEN** a mech with engine rating 300 and 75 tons
- **WHEN** calculateProperties("masc-is", { engineRating: 300, tonnage: 75 }) is called
- **THEN** look up formulas in registry
- **AND** evaluate weight formula: ceil(300 / 20) = 15 tons
- **AND** return weight = 15, criticalSlots = 15

#### Scenario: Calculate physical weapon properties with damage

- **GIVEN** a 75-ton mech
- **WHEN** calculateProperties("hatchet", { tonnage: 75 }) is called
- **THEN** evaluate weight formula: ceil(75 / 15) = 5 tons
- **AND** evaluate slots formula: EQUALS_WEIGHT = 5
- **AND** evaluate damage formula: floor(75 / 5) = 15
- **AND** return { weight: 5, criticalSlots: 5, cost: 25000, damage: 15 }

#### Scenario: Calculate Sword damage with bonus

- **GIVEN** a 50-ton mech
- **WHEN** calculateProperties("sword", { tonnage: 50 }) is called
- **THEN** evaluate damage formula: floor(50 / 10) + 1 = 6
- **AND** return damage = 6

#### Scenario: Calculate custom equipment

- **GIVEN** custom formulas registered for "my-custom-equipment"
- **WHEN** calculateProperties("my-custom-equipment", context) is called
- **THEN** use custom formulas from registry
- **AND** return calculated properties

#### Scenario: Unknown equipment

- **GIVEN** no formulas exist for "unknown-equipment"
- **WHEN** calculateProperties("unknown-equipment", context) is called
- **THEN** throw ValidationError "Unknown variable equipment: unknown-equipment"

### Requirement: Check Variable Equipment

The system SHALL identify whether equipment has variable properties by checking registry presence.

#### Scenario: Builtin variable equipment

- **WHEN** isVariable("targeting-computer-is") is called
- **THEN** return true (formulas exist in registry)

#### Scenario: Custom variable equipment

- **GIVEN** custom formulas registered for "my-custom-tc"
- **WHEN** isVariable("my-custom-tc") is called
- **THEN** return true

#### Scenario: Non-variable equipment

- **WHEN** isVariable("weapon-medium-laser-is") is called
- **THEN** return false (no formulas in registry)

### Requirement: Get Required Context

The system SHALL report what context fields are needed for variable equipment, extracted from formula definitions.

#### Scenario: Targeting Computer context

- **WHEN** getRequiredContext("targeting-computer-is") is called
- **THEN** return formulas.requiredContext = ["directFireWeaponTonnage"]

#### Scenario: MASC context

- **WHEN** getRequiredContext("masc-is") is called
- **THEN** return formulas.requiredContext = ["engineRating", "tonnage"]

#### Scenario: Unknown equipment

- **WHEN** getRequiredContext("unknown-equipment") is called
- **THEN** return empty array []

### Requirement: Formula Type System

The system SHALL define a structured formula type system for variable equipment calculations.

#### Scenario: Define formula types

- **WHEN** defining a variable equipment formula
- **THEN** formula type MUST be one of: FIXED, CEIL_DIVIDE, FLOOR_DIVIDE, MULTIPLY, MULTIPLY_ROUND, EQUALS_WEIGHT, EQUALS_FIELD, MIN, MAX, PLUS
- **AND** each type has specific required fields

#### Scenario: PLUS combinator

- **GIVEN** a formula with type PLUS and a base formula with a bonus value
- **WHEN** evaluating the formula
- **THEN** return the result of the base formula plus the bonus value

#### Scenario: MIN combinator

- **GIVEN** a formula with type MIN and formulas array
- **WHEN** evaluating the formula
- **THEN** return the minimum value of all sub-formula evaluations

#### Scenario: MAX combinator

- **GIVEN** a formula with type MAX and formulas array
- **WHEN** evaluating the formula
- **THEN** return the maximum value of all sub-formula evaluations

### Requirement: Formula Evaluator

The system SHALL provide a generic formula evaluator that interprets formula definitions.

#### Scenario: Evaluate CEIL_DIVIDE formula

- **GIVEN** a formula { type: 'CEIL_DIVIDE', field: 'directFireWeaponTonnage', divisor: 4 }
- **AND** context { directFireWeaponTonnage: 10 }
- **WHEN** FormulaEvaluator.evaluate(formula, context) is called
- **THEN** return ceil(10 / 4) = 3

#### Scenario: Evaluate MULTIPLY_ROUND formula

- **GIVEN** a formula { type: 'MULTIPLY_ROUND', field: 'tonnage', multiplier: 0.05, roundTo: 0.5 }
- **AND** context { tonnage: 75 }
- **WHEN** FormulaEvaluator.evaluate(formula, context) is called
- **THEN** return 4.0 (75 × 0.05 = 3.75, rounded up to nearest 0.5)

#### Scenario: Evaluate nested MIN formula

- **GIVEN** a formula { type: 'MIN', formulas: [{ type: 'FIXED', value: 10 }, { type: 'CEIL_DIVIDE', field: 'rating', divisor: 25 }] }
- **AND** context { rating: 300 }
- **WHEN** evaluating the formula
- **THEN** return min(10, ceil(300/25)) = min(10, 12) = 10

#### Scenario: Missing context field

- **GIVEN** a formula referencing field 'engineRating'
- **AND** context without engineRating
- **WHEN** evaluating the formula
- **THEN** throw ValidationError with message indicating missing field

### Requirement: Formula Registry

The system SHALL provide a layered formula registry supporting both builtin and custom formulas.

#### Scenario: Get builtin formulas

- **GIVEN** builtin formulas are defined for "targeting-computer-is"
- **WHEN** FormulaRegistry.getFormulas("targeting-computer-is") is called
- **THEN** return the builtin formula definitions

#### Scenario: Custom overrides builtin

- **GIVEN** builtin formulas exist for "targeting-computer-is"
- **AND** custom formulas are registered for "targeting-computer-is"
- **WHEN** FormulaRegistry.getFormulas("targeting-computer-is") is called
- **THEN** return the custom formula definitions (not builtin)

#### Scenario: Get custom-only formulas

- **GIVEN** custom formulas are registered for "custom-equipment-123"
- **AND** no builtin formulas exist for that ID
- **WHEN** FormulaRegistry.getFormulas("custom-equipment-123") is called
- **THEN** return the custom formula definitions

#### Scenario: No formulas exist

- **GIVEN** no builtin or custom formulas for "unknown-equipment"
- **WHEN** FormulaRegistry.getFormulas("unknown-equipment") is called
- **THEN** return undefined

### Requirement: Custom Formula Registration

The system SHALL allow runtime registration of custom equipment formulas.

#### Scenario: Register custom formulas

- **GIVEN** a new custom equipment "my-custom-tc"
- **WHEN** FormulaRegistry.registerCustomFormulas("my-custom-tc", formulas) is called
- **THEN** formulas are stored in memory
- **AND** formulas are persisted to IndexedDB

#### Scenario: Update custom formulas

- **GIVEN** custom formulas exist for "my-custom-tc"
- **WHEN** registerCustomFormulas("my-custom-tc", newFormulas) is called
- **THEN** replace existing formulas with new formulas

#### Scenario: Unregister custom formulas

- **GIVEN** custom formulas exist for "my-custom-tc"
- **WHEN** FormulaRegistry.unregisterCustomFormulas("my-custom-tc") is called
- **THEN** formulas are removed from memory
- **AND** formulas are removed from IndexedDB

### Requirement: Custom Formula Persistence

The system SHALL persist custom formulas in IndexedDB across sessions.

#### Scenario: Load custom formulas on initialization

- **GIVEN** custom formulas were previously saved to IndexedDB
- **WHEN** FormulaRegistry.initialize() is called
- **THEN** load all custom formulas into memory

#### Scenario: Persist on registration

- **GIVEN** FormulaRegistry is initialized
- **WHEN** registerCustomFormulas is called
- **THEN** save formulas to IndexedDB 'custom-formulas' store

### Requirement: Builtin Variable Equipment Formulas

The system SHALL define data-driven formulas for all standard variable equipment. Each scenario lists weight; slots; cost; requiredContext.

#### Scenario: Targeting Computer IS formula

- **THEN** "targeting-computer-is": CEIL_DIVIDE(directFireWeaponTonnage, 4); EQUALS_WEIGHT; MULTIPLY(weight, 10000); ["directFireWeaponTonnage"]

#### Scenario: Targeting Computer Clan formula

- **THEN** "targeting-computer-clan": CEIL_DIVIDE(directFireWeaponTonnage, 5); EQUALS_WEIGHT; MULTIPLY(weight, 10000)

#### Scenario: MASC IS formula

- **THEN** "masc-is": ROUND_DIVIDE(tonnage, 20), rounding to nearest (85 t → 4, 90 t → 5); EQUALS_WEIGHT; MULTIPLY(tonnage, 1000); ["tonnage"]

#### Scenario: MASC Clan formula

- **THEN** "masc-clan": ROUND_DIVIDE(tonnage, 25); EQUALS_WEIGHT; MULTIPLY(tonnage, 1000); ["tonnage"]

#### Scenario: Supercharger formula

- **THEN** "supercharger": MULTIPLY_ROUND(engineWeight, 0.1, roundTo 0.5); FIXED(1); MULTIPLY(engineWeight, 10000); ["engineWeight"]

#### Scenario: Partial Wing formula

- **THEN** "partial-wing": MULTIPLY_ROUND(tonnage, 0.05, roundTo 0.5); FIXED(6); MULTIPLY(weight, 50000); ["tonnage"]

#### Scenario: TSM formula

- **THEN** "tsm": FIXED(0); FIXED(6); MULTIPLY(tonnage, 16000); ["tonnage"]

### Requirement: Physical Weapon Formula Definitions

The system SHALL define data-driven formulas for all standard physical weapons. Each scenario lists weight; slots; cost (when defined); damage. Every physical weapon requires ["tonnage"].

#### Scenario: Hatchet formula

- **THEN** "hatchet": CEIL_DIVIDE(tonnage, 15); EQUALS_WEIGHT; MULTIPLY(weight, 5000); FLOOR_DIVIDE(tonnage, 5)

#### Scenario: Sword formula

- **THEN** "sword": CEIL_DIVIDE(tonnage, 15); EQUALS_WEIGHT; MULTIPLY(weight, 10000); PLUS(FLOOR_DIVIDE(tonnage, 10), 1)

#### Scenario: Mace formula

- **THEN** "mace": CEIL_DIVIDE(tonnage, 10); EQUALS_WEIGHT; MULTIPLY(weight, 7500); FLOOR_DIVIDE(tonnage, 4)

#### Scenario: Claws formula (Clan)

- **THEN** "claws": CEIL_DIVIDE(tonnage, 15); EQUALS_WEIGHT; FLOOR_DIVIDE(tonnage, 7)

#### Scenario: Lance formula

- **THEN** "lance": CEIL_DIVIDE(tonnage, 20); EQUALS_WEIGHT; PLUS(FLOOR_DIVIDE(tonnage, 5), 1)

#### Scenario: Talons formula (Clan)

- **THEN** "talons": CEIL_DIVIDE(tonnage, 15); EQUALS_WEIGHT; FLOOR_DIVIDE(tonnage, 7)

#### Scenario: Retractable Blade formula

- **THEN** "retractable-blade": MULTIPLY_ROUND(tonnage, 0.05, 0.5); FIXED(1) per arm; FLOOR_DIVIDE(tonnage, 10)

#### Scenario: Flail formula

- **THEN** "flail": CEIL_DIVIDE(tonnage, 5); EQUALS_WEIGHT; PLUS(FLOOR_DIVIDE(tonnage, 4), 2)

#### Scenario: Wrecking Ball formula

- **THEN** "wrecking-ball": CEIL_DIVIDE(tonnage, 10); EQUALS_WEIGHT; PLUS(FLOOR_DIVIDE(tonnage, 5), 3)

### Requirement: Damage Formula Support

The system SHALL support optional damage calculation in variable equipment formulas.

#### Scenario: Formula set with damage

- **GIVEN** a formula definition with damage field
- **WHEN** evaluating the formula set
- **THEN** calculate damage using the provided formula
- **AND** include damage in returned properties

#### Scenario: Formula set without damage

- **GIVEN** a formula definition without damage field (e.g., Targeting Computer)
- **WHEN** evaluating the formula set
- **THEN** do not include damage in returned properties
- **AND** return undefined for damage field

### Requirement: JSON Equipment Loading

The system SHALL load equipment definitions from JSON files at runtime.

#### Scenario: Load official equipment

- **GIVEN** the application is initializing
- **WHEN** EquipmentLoaderService.loadOfficialEquipment() is called
- **THEN** `loadOfficialEquipmentSource` SHALL discover files from
  `public/data/equipment/official/index.json` when that index is available
- **AND** load every mapped JSON file into the loader category maps
- **AND** when the index or any category map is unavailable or not an object,
  fail the load (`success: false`) rather than substituting a default file
  list; the index is the only topology authority
- **AND** return IEquipmentLoadResult with success, itemsLoaded, errors, and
  warnings

#### Scenario: Load weapon categories

- **GIVEN** official equipment is being loaded
- **WHEN** processing weapon files
- **THEN** read the `weapons` file map from
  `public/data/equipment/official/index.json`
- **AND** load every mapped split file (currently including
  `weapons/energy-laser.json`, `weapons/energy-ppc.json`,
  `weapons/energy-other.json`, the split ballistic and missile files, and
  `weapons/physical.json`)
- **AND** do not require obsolete aggregate paths such as
  `weapons/energy.json` or `weapons/ballistic.json`
- **AND** convert raw JSON to typed IWeapon objects

#### Scenario: Load other equipment

- **GIVEN** official equipment is being loaded
- **WHEN** processing non-weapon files
- **THEN** read the `ammunition`, `electronics`, and `miscellaneous` file maps
  from `public/data/equipment/official/index.json`
- **AND** load each mapped split file under its category directory
- **AND** do not require obsolete aggregate paths such as `ammunition.json`,
  `electronics.json`, or `miscellaneous.json`
- **AND** convert to appropriate typed objects (IAmmunition, IElectronics, IMiscEquipment)

#### Scenario: Equipment load failure

- **GIVEN** a mapped official JSON file is missing, unreadable, or fails JSON
  parse
- **WHEN** `EquipmentLoaderService.loadOfficialEquipment()` processes the
  current file list
- **THEN** `readJsonFile` SHALL return null after a path-bearing warning
- **AND** `loadOfficialEquipmentSource` SHALL record a path-bearing error and
  warning
- **AND** continue loading remaining files across `weapons`, `ammunition`,
  `electronics`, and `miscellaneous`
- **AND** keep successfully converted rows in the category maps
- **AND** count those retained rows in `IEquipmentLoadResult.itemsLoaded`
- **AND** return `success: false`
- **AND** `getIsLoaded()` SHALL equal `result.success` (false)
- **AND** `getLoadErrors()` SHALL equal `result.errors`
- **AND** this continuation SHALL apply only to read, JSON-parse, missing, and
  unreadable failures — not to schema-drift throws

#### Scenario: Strict schema-bridge drift stops traversal

- **GIVEN** `NODE_ENV` is not `production` and
  `MEKSTATION_STRICT_SCHEMA_BRIDGE=1`
- **AND** a mapped file reads as JSON but `validateShapeFromFile` finds
  schema-invalid rows
- **WHEN** `loadOfficialEquipmentSource` runs the schema-bridge gate
- **THEN** `validateShape` SHALL throw before converting that file's rows
- **AND** the outer catch in `loadOfficialEquipmentSource` SHALL stop remaining
  file traversal
- **AND** the catch SHALL append `Failed to load equipment: ${e}` to `errors`
- **AND** return `success: false` with `itemsLoaded` equal to rows converted
  before the throw
- **AND** `getIsLoaded()` SHALL equal `result.success` (false)
- **AND** this path SHALL NOT continue remaining mapped files

#### Scenario: Successful retry after partial load failure

- **GIVEN** a previous official load recorded file-level errors while retaining
  successful rows
- **WHEN** `loadOfficialEquipment()` is called again and every mapped file loads
- **THEN** return `IEquipmentLoadResult` with `success: true`, empty `errors`,
  and empty `warnings`
- **AND** `getIsLoaded()` SHALL equal `result.success` (true)
- **AND** `getLoadErrors()` SHALL be empty

### Requirement: Custom Equipment Loading

The system SHALL load user-defined equipment from custom JSON files.

#### Scenario: Load custom equipment from file

- **GIVEN** a user provides a custom equipment JSON file
- **WHEN** EquipmentLoaderService.loadCustomEquipment(file) is called
- **THEN** parse and validate the JSON content
- **AND** register valid items in the EquipmentRegistry
- **AND** return IEquipmentLoadResult with details

#### Scenario: Custom equipment validation

- **GIVEN** custom equipment data is provided
- **WHEN** validating the data
- **THEN** check required fields (id, name, weight, criticalSlots, techBase)
- **AND** validate enum values (TechBase, RulesLevel)
- **AND** return validation errors for invalid data

#### Scenario: Custom equipment ID conflicts

- **GIVEN** custom equipment has same ID as official equipment
- **WHEN** loading custom equipment
- **THEN** custom equipment SHALL override official equipment
- **AND** log a warning about the override

### Requirement: Equipment Registry

The system SHALL maintain an in-memory registry of all loaded equipment.

#### Scenario: Register equipment

- **GIVEN** equipment data is loaded from JSON
- **WHEN** EquipmentRegistry.register(item) is called
- **THEN** store the item indexed by ID
- **AND** create name-to-ID mapping for lookup

#### Scenario: Get by ID

- **GIVEN** equipment is registered
- **WHEN** EquipmentRegistry.getById("medium-laser") is called
- **THEN** return the equipment object
- **AND** return null if ID not found

#### Scenario: Get by name

- **GIVEN** equipment is registered
- **WHEN** EquipmentRegistry.getByName("Medium Laser") is called
- **THEN** return the equipment object
- **AND** support case-insensitive matching

#### Scenario: Search equipment

- **GIVEN** equipment is registered
- **WHEN** EquipmentRegistry.search({ category: "Energy", techBase: "CLAN" }) is called
- **THEN** return array of matching equipment
- **AND** support filtering by category, techBase, rulesLevel, and name

### Requirement: Equipment Name Mapping

The system SHALL map MTF equipment names to canonical IDs.

#### Scenario: Load name mappings

- **GIVEN** the application is initializing
- **WHEN** EquipmentNameMapper is initialized
- **THEN** load mappings from `public/data/equipment/name-mappings.json`

#### Scenario: Resolve canonical ID

- **GIVEN** an MTF equipment name "Medium Laser"
- **WHEN** EquipmentNameMapper.getCanonicalId("Medium Laser") is called
- **THEN** return "medium-laser"

#### Scenario: Resolve legacy names

- **GIVEN** an MTF uses legacy name "AC/20"
- **WHEN** EquipmentNameMapper.getCanonicalId("AC/20") is called
- **THEN** return "autocannon-20"

#### Scenario: Unknown equipment name

- **GIVEN** an unrecognized equipment name
- **WHEN** EquipmentNameMapper.getCanonicalId("Unknown Weapon") is called
- **THEN** return null
- **AND** log a warning for later review

#### Scenario: Add custom mapping

- **GIVEN** a user wants to add a custom name mapping
- **WHEN** EquipmentNameMapper.addMapping("Custom Laser", "custom-laser-id") is called
- **THEN** store the mapping for future lookups

### Requirement: Canonical Equipment ID Normalization

The system SHALL expose exactly one canonical `normalizeEquipmentId` function,
the catalog-driven normalizer that resolves an arbitrary equipment ID or name
against the equipment catalog, name mappings, alias maps, abbreviation maps, and
regex patterns, and every equipment-resolution pipeline (MTF import, unit-loader
resolution, simulation-runner hydration, and BV catalog lookup) SHALL route
equipment-ID normalization through it. No pipeline SHALL maintain a divergent
local normalization implementation; any same-named local export SHALL be a
re-export shim that delegates to the canonical function.

#### Scenario: Same input resolves identically across all pipelines

- **GIVEN** an ambiguous equipment input such as "Ultra AC/5" or "Rotary AC/5"
- **WHEN** the MTF importer, the unit-loader resolution path, the simulation
  hydration path, and the BV catalog lookup each normalize that input
- **THEN** all four SHALL produce the same canonical equipment key
- **AND** the key SHALL be the one the canonical catalog-driven normalizer
  returns

#### Scenario: Divergent local normalizers are removed

- **GIVEN** a pipeline previously held its own `normalizeEquipmentId`
  implementation
- **WHEN** that pipeline normalizes an equipment ID after this change
- **THEN** it SHALL call the canonical normalizer directly or through a thin
  site-specific adapter
- **AND** no two pipelines SHALL return different canonical keys for the same
  input

#### Scenario: Site-specific context is supplied at the adapter boundary

- **GIVEN** a pipeline that requires extra context to normalize, such as a unit
  tech base for Clan/IS disambiguation or ammo-key shaping
- **WHEN** that pipeline normalizes an equipment ID
- **THEN** the context SHALL be supplied to a thin adapter that delegates to the
  canonical normalizer
- **AND** the canonical normalizer SHALL NOT be forked into a context-specific
  copy

#### Scenario: Catalog availability on the hydration path

- **GIVEN** the simulation-runner hydration path normalizes equipment before the
  equipment catalog is loaded
- **WHEN** the canonical normalizer is invoked on that path
- **THEN** the catalog SHALL be available, loaded, or pre-warmed so normalization
  resolves against the catalog rather than degrading to a lossy fallback

### Requirement: Equipment Schema Validation

The system SHALL validate equipment data against JSON Schema definitions.

#### Scenario: Validate weapon data

- **GIVEN** weapon JSON data is loaded
- **WHEN** validation is performed
- **THEN** check against `public/data/equipment/_schema/weapon-schema.json`
- **AND** return validation errors if schema violations found

#### Scenario: Validate ammunition data

- **GIVEN** ammunition JSON data is loaded
- **WHEN** validation is performed
- **THEN** check against `public/data/equipment/_schema/ammunition-schema.json`

#### Scenario: Validation result structure

- **GIVEN** equipment data is validated
- **WHEN** returning validation result
- **THEN** return IEquipmentValidationResult with isValid boolean and errors array

### Requirement: Equipment Loader Initialization State

The EquipmentLoaderService SHALL track its loading state and provide status information.

#### Scenario: Check loaded state

- **GIVEN** the equipment loader has been instantiated
- **WHEN** calling `getIsLoaded()`
- **THEN** return `true` only if the last `loadOfficialEquipment()` returned
  `IEquipmentLoadResult.success`
- **AND** return `false` before the first load, or when that result recorded any
  file-level errors
- **AND** `getIsLoaded()` SHALL equal that result's `success` flag
- **AND** retained successful rows SHALL remain queryable from the loader maps
  even when this flag is false

#### Scenario: Get total count

- **GIVEN** the equipment loader has loaded data
- **WHEN** calling `getTotalCount()`
- **THEN** return sum of all loaded equipment items across all categories

#### Scenario: Get load errors

- **GIVEN** the equipment loader attempted to load data
- **WHEN** calling `getLoadErrors()`
- **THEN** return the path-bearing error messages from the last official load
- **AND** include failures from each of the four indexed categories when those
  mapped files fail
- **AND** return an empty array after a clean successful load or retry

### Requirement: Equipment Lookup Service Initialization

The EquipmentLookupService SHALL support async initialization and track data source.

#### Scenario: Initialize service

- **GIVEN** a new EquipmentLookupService instance
- **WHEN** calling `initialize()`
- **THEN** system SHALL attempt to load from EquipmentLoaderService
- **AND** system SHALL be idempotent (subsequent calls return same promise)
- **AND** system SHALL set `initialized` flag to true when complete

#### Scenario: Check initialization state

- **GIVEN** the lookup service exists
- **WHEN** calling `isInitialized()`
- **THEN** return `true` if `initialize()` has completed
- **AND** return `false` if not yet initialized

#### Scenario: Get data source

- **GIVEN** the lookup service has initialized
- **WHEN** calling `getDataSource()`
- **THEN** return `'json'` only if the last official load succeeded
  (`IEquipmentLoadResult.success`) and loaded at least 100 items
- **AND** return `'fallback'` if that load failed, recorded file-level errors,
  or loaded fewer than 100 items

#### Scenario: Get load result

- **GIVEN** the lookup service has initialized
- **WHEN** calling `getLoadResult()`
- **THEN** return the IEquipmentLoadResult from the loader
- **AND** return null if not yet initialized

### Requirement: Equipment Lookup Fallback Behavior

Equipment utility functions SHALL fall back to hardcoded definitions when JSON
data is unavailable.

This fallback is limited to runtime utility lookup. It is not official catalog
data and SHALL NOT be used to satisfy official equipment validation, combat
parity, or catalog completeness checks. Those checks must report a missing
source-backed row as a gap.

Each lookup SHALL call `getEquipmentLoader()`, use JSON data only when `getIsLoaded()` is true by trying the typed getter, and otherwise, or when the ID is missing, return the fallback map entry.

#### Scenario: Heat sink equipment lookup

- **WHEN** calling `getHeatSinkEquipment(type)`
- **THEN** it SHALL try `getMiscEquipmentById(id)` then `HEAT_SINK_FALLBACKS[id]`, which covers all standard heat sink types

#### Scenario: Jump jet equipment lookup

- **WHEN** calling `getJumpJetEquipment(tonnage, type)`
- **THEN** it SHALL try `getMiscEquipmentById(id)` then `JUMP_JET_FALLBACKS[id]`, which covers light/medium/heavy standard and improved jets

#### Scenario: Targeting computer equipment lookup

- **WHEN** calling `getTargetingComputerEquipment(techBase)`
- **THEN** it SHALL try `getElectronicsById(id)` then `TARGETING_COMPUTER_FALLBACKS[id]`, which covers IS and Clan targeting computers

#### Scenario: Enhancement equipment lookup

- **WHEN** calling `getEnhancementEquipment(type, techBase)` for MASC, TSM or Supercharger
- **THEN** it SHALL try `getMiscEquipmentById(id)` then `ENHANCEMENT_FALLBACKS[id]`, which covers MASC (IS/Clan), TSM and Supercharger

### Requirement: Equipment Filter Functions with Hardcoded IDs

Equipment filter functions SHALL use hardcoded ID lists for filtering equipment from unit loadouts, returning the equipment array without matching entries.

#### Scenario: Filter out heat sinks

- **WHEN** calling `filterOutHeatSinks(equipment)`
- **THEN** entries in `HEAT_SINK_EQUIPMENT_IDS` (all heat sink IDs) SHALL be removed

#### Scenario: Filter out jump jets

- **WHEN** calling `filterOutJumpJets(equipment)`
- **THEN** entries in `JUMP_JET_EQUIPMENT_IDS` (all jump jet IDs) SHALL be removed

#### Scenario: Filter out targeting computers

- **WHEN** calling `filterOutTargetingComputer(equipment)`
- **THEN** entries in `TARGETING_COMPUTER_IDS` (IS and Clan) SHALL be removed

#### Scenario: Filter out enhancements

- **WHEN** calling `filterOutEnhancementEquipment(equipment)`
- **THEN** entries in `ENHANCEMENT_EQUIPMENT_IDS` (MASC, TSM, Supercharger) SHALL be removed

### Requirement: MegaMek Ammunition Name Resolution

The equipment registry SHALL resolve catalog-backed MegaMek internal ammunition names using its ammunition alias owner. Aliases SHALL recognize compact IS and CL tech prefixes, supported weapon-code synonyms, ammunition-first and ammunition-last names, and optional omnipod and Artemis/Narc capability labels. Bin sizes and munition variants SHALL remain significant. Missing or inconsistent catalog definitions SHALL NOT be replaced with a different ammunition kind or bin size.

#### Scenario: Compact autocannon and missile tokens

- **WHEN** the registry resolves ISAC20 Ammo and ISLRM20 Ammo
- **THEN** it returns ac-20-ammo and ammo-lrm-20 respectively

#### Scenario: Clan mounting and guidance capability labels

- **WHEN** the registry resolves CLAMS Ammo (omnipod) and ISLRM15 Ammo Artemis-capable
- **THEN** it returns clan-ams-ammo and ammo-lrm-15 respectively
- **AND** the dedicated Clan AMS bin retains its own catalog capacity and battle value

#### Scenario: Half bin identity

- **WHEN** the registry resolves IS Machine Gun Ammo - Half (omnipod)
- **THEN** it returns mg-ammo-half with weight 0.5 tons
- **AND** it does not substitute a full-ton bin for unsupported half-bin ammunition

#### Scenario: Unsupported ammunition

- **WHEN** ISFluidGun Ammo, ISAC20 Ammo Half, or ISAC20 Ammo Inferno has no matching ammunition definition
- **THEN** lookup remains unresolved instead of returning standard full-ton AC/20 ammunition

