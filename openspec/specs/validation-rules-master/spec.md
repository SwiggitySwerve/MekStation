# Validation Rules Master Document

## Purpose

Pointer: `unit-validation-framework` is the authoritative capability for runtime unit-validation behavior under `src/utils/validation`. This document remains the historical validation-rule catalog and cross-reference for error messages, severity levels, and source specifications until the catalog is merged or split under a distinct code home.

## Rule Catalog

Each rule has a stable ID, a severity and a message template. `{x}` marks an interpolated value. Rulebook sources: TechManual construction rules, Total Warfare, BattleMech Manual.

### Property Validation

| ID           | Rule                                                                         | Severity | Message                                                                       |
| ------------ | ---------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| VAL-PROP-001 | Entity id is non-empty after trim                                            | Error    | `Entity must have non-empty id`                                               |
| VAL-PROP-002 | Entity name is non-empty after trim                                          | Error    | `Entity must have non-empty name`                                             |
| VAL-PROP-003 | Weight is finite and ≥ 0                                                     | Error    | `Component weight must be a non-negative finite number`                       |
| VAL-PROP-004 | Critical slots are an integer ≥ 0                                            | Error    | `Critical slots must be a non-negative integer`                               |
| VAL-PROP-005 | Extinction year, when present, is not before introduction year               | Error    | `Extinction year must be after introduction year`                             |
| VAL-PROP-006 | Cost is finite and ≥ 0                                                       | Error    | `Cost must be a non-negative finite number`                                   |
| VAL-PROP-007 | Battle Value is finite and ≥ 0                                               | Error    | `Battle Value must be a non-negative finite number`                           |
| VAL-PROP-008 | Page reference, when present, is a positive integer                          | Warning  | `Page reference must be a positive integer`                                   |
| VAL-PROP-009 | Use `weight` and `criticalSlots`; reject `tons`, `mass`, `tonnage`, `slots`, `critSlots` | Error | `Use standardized property name: 'weight' for mass, 'criticalSlots' for slots` |

### Range Validation

| ID            | Rule                                                                       | Severity       | Message                                                                    |
| ------------- | -------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------- |
| VAL-RANGE-001 | BattleMech tonnage is 20–100 and divisible by 5                            | Critical Error | `BattleMech tonnage must be between 20 and 100 tons and divisible by 5`    |
| VAL-RANGE-002 | Percentage is finite and 0–100                                             | Error          | `Percentage must be between 0 and 100`                                     |
| VAL-RANGE-003 | Introduction year is an integer 2443–3250                                  | Error          | `Component must have a valid introduction year (2443-3250)`                |
| VAL-RANGE-004 | Engine rating is 10–500 in multiples of 5                                  | Critical Error | `Engine rating must be between 10 and 500 in multiples of 5`               |
| VAL-RANGE-005 | Head armor ≤ 9                                                             | Error          | `Head armor maximum is 9 points`                                           |
| VAL-RANGE-006 | Non-head location armor ≤ 2 × structure points                             | Error          | `Location armor exceeds maximum (max: {2 × structurePoints})`              |
| VAL-RANGE-007 | Jump MP ≤ walk MP (standard jets) or ≤ run MP (improved/extended jets)     | Error          | `Jump MP cannot exceed walk MP (standard jets) or run MP (extended jets)`  |
| VAL-RANGE-008 | Value is finite and within [min, max]                                      | Error          | `{Field} must be between {min} and {max}`                                  |

### Enum Validation

| ID           | Rule                                                                                                                                  | Severity | Message                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| VAL-ENUM-001 | Component tech base is `INNER_SPHERE` or `CLAN`                                                                                       | Error    | `Component must have a valid TechBase value (INNER_SPHERE or CLAN)`                             |
| VAL-ENUM-002 | Rules level is `INTRODUCTORY`, `STANDARD`, `ADVANCED` or `EXPERIMENTAL`                                                               | Error    | `Component must have a valid rules level (INTRODUCTORY, STANDARD, ADVANCED, or EXPERIMENTAL)`   |
| VAL-ENUM-003 | Era is `AGE_OF_WAR`, `STAR_LEAGUE`, `EARLY_SUCCESSION_WAR`, `LATE_SUCCESSION_WAR`, `CLAN_INVASION`, `CIVIL_WAR`, `JIHAD` or `DARK_AGE` | Error    | `Component must have a valid Era value`                                                         |
| VAL-ENUM-004 | Component tech base is binary; Mixed applies only to units                                                                            | Error    | `Components must have binary tech base (Inner Sphere or Clan). Mixed applies only to units.`    |
| VAL-ENUM-005 | Declared unit tech base matches component composition                                                                                 | Warning  | `Unit tech base does not match component composition`                                           |
| VAL-ENUM-006 | Era matches `getEraFromYear(introductionYear)`                                                                                        | Warning  | `Era classification does not match introduction year`                                           |

### Tech Base Compatibility

| ID           | Rule                                                                            | Severity | Message                                                                                     |
| ------------ | ------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| VAL-TECH-001 | On non-mixed units, component tech base equals unit tech base                   | Error    | `Component tech base {componentTechBase} is incompatible with unit tech base {unitTechBase}` |
| VAL-TECH-002 | Pure IS/Clan units cannot use the opposite tech base's structural components    | Error    | `Inner Sphere unit cannot use Clan structural components (or vice versa)`                   |
| VAL-TECH-003 | XL engine variant matches unit tech base                                        | Error    | `XL Engine variant does not match unit tech base`                                           |
| VAL-TECH-004 | A unit cannot mix IS and Clan double heat sinks                                 | Error    | `Cannot mix Inner Sphere and Clan Double Heat Sinks on same unit`                           |
| VAL-TECH-005 | Clan units use only the Standard gyro (no XL, Compact, Heavy-Duty)              | Error    | `Clan units can only use Standard Gyro`                                                     |

### Era Availability

| ID          | Rule                                                                    | Severity | Message                                                                                  |
| ----------- | ----------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| VAL-ERA-001 | Campaign year ≥ introduction year                                       | Error    | `{Component} not yet invented in year {campaignYear} (introduced {introductionYear})`    |
| VAL-ERA-002 | Campaign year ≤ extinction year, when present                           | Error    | `{Component} is extinct/unavailable in year {campaignYear} (extinct {extinctionYear})`   |
| VAL-ERA-003 | Introduction year does not exceed the construction era's end year       | Error    | `Component not available in selected era`                                                |

### Rules Level Validation

| ID            | Rule                                                              | Severity | Message                                                                      |
| ------------- | ----------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------- |
| VAL-RULES-001 | Every tech-base entity has a valid `RulesLevel`                   | Error    | `Component must have a valid rules level`                                    |
| VAL-RULES-002 | Experimental components are not legal on an Advanced unit         | Warning  | `Experimental components are not legal for Advanced rules level`             |
| VAL-RULES-003 | Component rules level does not exceed the active filter           | Error    | `Component rules level {componentLevel} exceeds allowed level {filter}`      |

### Weight Budget Validation

| ID             | Rule                                                 | Severity       | Message                                                                                               |
| -------------- | ---------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| VAL-WEIGHT-001 | Compare allocated weight with declared tonnage       | See weight budget | `Total weight ({totalAllocated} tons) compared with declared tonnage ({tonnage} tons). Difference: {diff} tons`     |
| VAL-WEIGHT-002 | Total allocated weight does not exceed tonnage       | Critical Error | `Design is overweight by {totalAllocated - tonnage} tons`                                             |
| VAL-WEIGHT-003 | A BattleMech has unused tonnage                      | Warning        | `Design is underweight by {tonnage - totalAllocated} tons`                                            |
| VAL-WEIGHT-004 | Engine weight ≤ tonnage                              | Critical Error | `Engine weight ({engine.weight} tons) exceeds mech tonnage ({tonnage} tons)`                          |
| VAL-WEIGHT-005 | Armor weight fits the remaining tonnage              | Error          | `Armor allocation ({armorWeight} tons) exceeds remaining tonnage budget`                              |

### Critical Slot Validation

| ID           | Rule                                                                              | Severity | Message                                                                                     |
| ------------ | --------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| VAL-SLOT-001 | A slot holds at most one component                                                | Error    | `Slot already occupied by {component}`                                                      |
| VAL-SLOT-002 | Required slots ≤ available slots in the location                                  | Error    | `Insufficient slots in {location}. Required: {requiredSlots}, Available: {availableSlots}`  |
| VAL-SLOT-003 | Multi-slot equipment occupies consecutive slots                                   | Error    | `Multi-slot equipment requires {n} consecutive slots`                                       |
| VAL-SLOT-004 | Multi-slot equipment is not split across locations                                | Error    | `Components cannot be split across different locations`                                     |
| VAL-SLOT-005 | Equipment is placed only in its allowed locations                                 | Error    | `Component cannot be placed in {location}. Allowed locations: {allowedLocations}`           |
| VAL-SLOT-006 | With a standard cockpit the head has one equipment slot (slot 3)                  | Error    | `Head has only 1 available equipment slot (slot 3 with standard cockpit)`                   |
| VAL-SLOT-007 | Engine slots are fixed and unavailable to equipment                               | Error    | `Slots {slotIndices} are occupied by engine and cannot be used`                             |
| VAL-SLOT-008 | Gyro slots are fixed and unavailable to equipment                                 | Error    | `Slots {slotIndices} are occupied by gyro and cannot be used`                               |

### Structural Validation

| ID             | Rule                                                                  | Severity   | Message                                                                                                   |
| -------------- | --------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------- |
| VAL-STRUCT-001 | Front + rear armor ≤ 2 × structure points                             | Error      | `Total armor ({front + rear}) exceeds maximum ({structure × 2}) for {location}`                           |
| VAL-STRUCT-002 | Head armor ≤ 9 regardless of structure                                | Error      | `Head armor cannot exceed 9 points`                                                                       |
| VAL-STRUCT-003 | Rear armor only on CT, LT, RT                                         | Error      | `Rear armor only allowed on torso locations (CT, LT, RT)`                                                 |
| VAL-STRUCT-004 | Front + rear armor ≤ location maximum                                 | Error      | `Total armor (front {front} + rear {rear} = {total}) exceeds maximum ({max}) for {location}`              |
| VAL-STRUCT-005 | Total armor ≤ sum of location maximums                                | Error      | `Total armor ({totalArmor}) exceeds structural maximum ({maxArmor})`                                      |
| VAL-STRUCT-006 | Reinforced structure doubles points; Composite halves them            | Validation | `Structure points for {location} don't match multiplier for {structureType}`                              |
| VAL-STRUCT-007 | Structure weight equals the type's percentage of tonnage              | Error      | `Structure weight ({actual}) doesn't match calculated weight ({expected}) for {tonnage}-ton {structureType}` |
| VAL-STRUCT-008 | Endo Steel weight rounds up to the nearest 0.5 t                      | Validation | `Endo Steel weight must be rounded up to nearest 0.5 ton`                                                 |
| VAL-STRUCT-009 | Gyro weight = ceil(engineRating / 100) × gyro multiplier              | Error      | `Gyro weight ({actual}) doesn't match calculated weight ({expected}) for {engineRating} rating {gyroType}` |
| VAL-STRUCT-010 | Engine weight follows the engine type's formula                       | Error      | `Engine weight ({actual}) doesn't match calculated weight ({expected}) for {rating} {engineType}`         |

### Component Requirements

| ID           | Rule                                                              | Severity       | Message                                                     |
| ------------ | ----------------------------------------------------------------- | -------------- | ----------------------------------------------------------- |
| VAL-COMP-001 | At least 10 heat sinks                                            | Critical Error | `Unit must have at least 10 heat sinks (current: {count})`  |
| VAL-COMP-002 | Engine present                                                    | Critical Error | `Engine required`                                           |
| VAL-COMP-003 | Gyro present                                                      | Critical Error | `Gyro required`                                             |
| VAL-COMP-004 | Cockpit present                                                   | Critical Error | `Cockpit required`                                          |
| VAL-COMP-005 | Internal structure present                                        | Critical Error | `Internal structure required`                               |
| VAL-COMP-006 | Armor type selected (0 points allowed)                            | Critical Error | `Armor type must be selected`                               |
| VAL-COMP-007 | Shoulder actuators cannot be removed                              | Error          | `Shoulder actuators are fixed and cannot be removed`        |
| VAL-COMP-008 | Upper arm actuators cannot be removed                             | Error          | `Upper arm actuators are fixed and cannot be removed`       |
| VAL-COMP-009 | Hand actuator requires the lower arm actuator                     | Error          | `Hand actuator requires lower arm actuator to be present`   |
| VAL-COMP-010 | Hip, upper leg, lower leg and foot actuators cannot be removed    | Error          | `Leg actuators are fixed and cannot be removed`             |
| VAL-COMP-011 | Stealth armor requires Guardian ECM                               | Error          | `Stealth armor requires Guardian ECM equipment`             |
| VAL-COMP-012 | Stealth armor requires double heat sinks                          | Error          | `Stealth armor requires Double Heat Sinks`                  |

### Construction Sequence

| ID          | Rule                                                                       | Severity       | Message                                                                                                      |
| ----------- | -------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| VAL-SEQ-001 | Tonnage before any component                                               | Error          | `Select tonnage before choosing components`                                                                  |
| VAL-SEQ-002 | Engine before gyro (gyro weight depends on rating)                         | Error          | `Select engine before gyro (gyro weight depends on engine rating)`                                           |
| VAL-SEQ-003 | Structure before armor allocation                                          | Error          | `Select internal structure before allocating armor (maximum armor depends on structure)`                     |
| VAL-SEQ-004 | Fixed components (engine, gyro, actuators, cockpit) before equipment       | Warning        | `Complete fixed component allocation before adding equipment`                                                |
| VAL-SEQ-005 | An engine rating change recalculates gyro weight automatically             | Warning        | `Engine rating change requires gyro weight recalculation`                                                    |
| VAL-SEQ-006 | Tech base before structural components                                     | Warning        | `Declare tech base before selecting structural components`                                                   |
| VAL-SEQ-007 | Engine/gyro type changes report displaced equipment                        | Warning        | `Component change will displace equipment in slots {slotIndices}. Equipment to be removed: {components}`     |
| VAL-SEQ-008 | Construction year set before component selection                           | Warning        | `Set construction year to filter available components by era`                                                |
| VAL-SEQ-009 | Rules level filter set before component selection                          | Info           | `Set rules level filter to limit component complexity (Introductory, Standard, Advanced, Experimental)`       |
| VAL-SEQ-010 | A unit with validation errors cannot be completed                          | Critical Error | `Cannot complete unit with {errorCount} validation errors`                                                   |

### Placement Validation

| ID            | Rule                                                                         | Severity   | Message                                                                                               |
| ------------- | ---------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------- |
| VAL-PLACE-001 | Jump jets only in CT, LT, RT, LL, RL                                         | Error      | `Jump jets can only be placed in torso (CT, LT, RT) or legs (LL, RL)`                                 |
| VAL-PLACE-002 | Rear-facing weapons only in CT, LT, RT                                       | Error      | `Rear-facing weapons only allowed in torso locations (CT, LT, RT)`                                    |
| VAL-PLACE-003 | Torso-mounted cockpit is incompatible with XL gyro                           | Error      | `Torso-mounted cockpit incompatible with XL Gyro (slot conflict in CT slot 11)`                       |
| VAL-PLACE-004 | Actuators occupy slots 0–3 of limb locations (system-placed)                 | Error      | `Actuators must occupy slots 0-3 in limb locations`                                                   |
| VAL-PLACE-005 | Engine primary slots in CT; only XL/XXL/Light add side-torso slots           | Error      | `Engine primary slots must be in Center Torso`                                                        |
| VAL-PLACE-006 | Gyro in CT after the engine: slots 3–6 Standard, 3–8 XL, 3–4 Compact         | Error      | `Gyro must be placed in Center Torso slots 3-6 (Standard), 3-8 (XL), or 3-4 (Compact)`                |
| VAL-PLACE-007 | XL engine takes 3 (IS) or 2 (Clan) slots in each side torso                  | Error      | `XL Engine requires {3 IS or 2 Clan} slots in each side torso`                                        |
| VAL-PLACE-008 | Head equipment space: 1 slot with standard cockpit, 0 with command console/primitive | Warning | `Head has limited equipment space (1 slot with standard cockpit, 0 with command console/primitive)` |
| VAL-PLACE-009 | Partial wing takes 3 slots in each side torso                                | Error      | `Partial wing requires 3 slots in Left Torso and 3 slots in Right Torso`                              |
| VAL-PLACE-010 | Endo Steel/Composite slots are distributed across locations                  | Validation | `Endo Steel slots should be distributed across multiple locations`                                    |

### Severity Levels

- **Critical Error**: blocks save/export; unit is non-functional (overweight, invalid tonnage, missing engine/gyro/cockpit, fewer than 10 heat sinks, engine rating out of range).
- **Error**: violates construction rules; unit cannot be marked complete (armor over maximum, illegal location, tech base or era mismatch, slot overflow).
- **Warning**: legal but unusual; unit can be saved and warnings are listed (unused BattleMech tonnage, zero or minimal armor, head armor below 9, Advanced/Experimental content, mixed tech).

### Validation Order

Property → component → compatibility (tech base, era, rules level) → structural (armor vs structure, weight formulas) → integration (slots, placement) → budget (total weight and slots) → requirements (heat sink minimum, required components) → completeness. Construction dependencies: tonnage → tech base → engine → gyro, structure → armor, engine heat sinks → external heat sinks (10 minimum) → equipment → slot validation → final weight → complete.

### Message Format

A validation result carries `ruleId`, `severity`, `message`, `details` with the actual and expected values, `userAction`, `affectedComponents` and `source`. Messages state what is wrong, why when not obvious, how to fix it, and the values that caused it.

## Requirements

### Requirement: Validation Rule Registry

The system SHALL maintain a central registry of all validation rules.

#### Scenario: Rule registration

- **WHEN** registering a validation rule
- **THEN** rule SHALL be added to registry
- **AND** rule SHALL have unique identifier
- **AND** rule SHALL specify category and priority

### Requirement: Weight Validation

The system SHALL validate total and component weights.

#### Scenario: Total weight validation

- **WHEN** validating a BattleMech's total weight
- **THEN** the validator SHALL apply the [construction weight budget](../construction-rules-core/spec.md#requirement-weight-budget) once, without a second error for the same difference

### Requirement: Slot Validation

The system SHALL enforce the [location capacities](../critical-slot-allocation/spec.md#requirement-location-slot-counts) for the selected configuration. Free slots elsewhere cannot offset an overfilled location.

#### Scenario: Biped slot limits

- **WHEN** validating critical slots for Biped mechs
- **THEN** each arm and leg SHALL use its own Biped limit

#### Scenario: Quad slot limits

- **WHEN** validating critical slots for Quad mechs
- **THEN** all four legs SHALL use the Quad leg limit

#### Scenario: Tripod slot limits

- **WHEN** validating critical slots for Tripod mechs
- **THEN** the center leg SHALL count as a separate location

#### Scenario: QuadVee slot limits

- **WHEN** validating critical slots for QuadVee mechs
- **THEN** the Quad limits SHALL apply before reserving slots for conversion equipment

#### Scenario: LAM slot limits

- **WHEN** validating critical slots for LAM mechs in Mech mode
- **THEN** the Biped limits SHALL apply with the LAM's fixed components included

### Requirement: Tech Base Validation

The system SHALL validate tech base compatibility.

#### Scenario: Component compatibility

- **WHEN** validating component tech base
- **THEN** structural components MUST match unit tech base
- **AND** mixed tech units MAY have mixed equipment
- **AND** incompatible combinations SHALL produce error

### Requirement: Era Validation

The system SHALL validate era availability.

#### Scenario: Era restrictions

- **WHEN** validating component availability
- **THEN** introductionYear MUST be <= campaign year
- **AND** extinctionYear (if present) MUST be > campaign year
- **AND** unavailable components SHALL produce error

### Requirement: Validation Orchestration

The system SHALL orchestrate validation execution.

#### Scenario: Validation execution

- **WHEN** running full validation
- **THEN** rules SHALL execute in priority order
- **AND** results SHALL be aggregated
- **AND** all errors and warnings SHALL be reported

### Requirement: Configuration-Specific Slot Validation

The system SHALL use configuration-aware slot validation.

#### Scenario: Dynamic slot count calculation

- **WHEN** validating total slot usage
- **THEN** maximum slots SHALL be determined by mech configuration
- **AND** slot counts SHALL be imported from canonical source (CriticalSlotAllocation.ts)
- **AND** validation SHALL NOT use hardcoded slot limits

### Requirement: Validation Rule Registration with Configuration Filter

The system SHALL register all validation rules with configuration applicability.

#### Scenario: Rule registration with configuration filter

- **WHEN** registering a validation rule
- **THEN** rule SHALL include appliesTo array of MechConfiguration values
- **AND** empty appliesTo SHALL mean rule applies to all configurations

#### Scenario: Rule execution filtering

- **WHEN** executing validation for a unit
- **THEN** only rules whose appliesTo is empty or includes the unit's configuration SHALL execute

### Requirement: Quad-Specific Validation Rules

The system SHALL validate quad mech construction rules.

#### Scenario: Quad no hand actuators

- **GIVEN** unit is QUAD configuration
- **WHEN** validation runs
- **THEN** hand or lower arm actuators SHALL generate ERROR

#### Scenario: Quad no hand weapons

- **GIVEN** unit is QUAD configuration
- **WHEN** equipment includes hand weapons (hatchet, sword, claw, mace)
- **THEN** validator SHALL reject equipment with "Hand weapons cannot be mounted on quad mechs"

#### Scenario: Quad turret mounting

- **GIVEN** unit is QUAD configuration
- **WHEN** weapons are mounted facing rear arc without a turret
- **THEN** validator SHALL generate WARNING

#### Scenario: Quad leg equipment distribution

- **GIVEN** unit is QUAD configuration
- **WHEN** equipment requires leg mounting (tracks, talons, jump boosters)
- **THEN** equipment SHALL be distributed across all 4 legs
- **AND** uneven distribution SHALL generate ERROR

### Requirement: LAM-Specific Validation Rules

The system SHALL validate LAM construction rules.

#### Scenario: LAM Landing Gear required

- **GIVEN** unit is LAM configuration
- **WHEN** Landing Gear is missing from CT, LT or RT
- **THEN** validator SHALL generate ERROR naming the required locations

#### Scenario: LAM Avionics required

- **GIVEN** unit is LAM configuration
- **WHEN** Avionics is missing from Head, LT or RT
- **THEN** validator SHALL generate ERROR

#### Scenario: LAM prohibited equipment

- **GIVEN** unit is LAM configuration
- **WHEN** equipment includes heavy gauss rifle, supercharger, modular armor or jump boosters
- **THEN** validator SHALL reject equipment

#### Scenario: LAM mode weapon restrictions

- **GIVEN** LAM unit has weapons mounted
- **WHEN** displaying mode-specific validation
- **THEN** Fighter mode SHALL show warnings for leg-mounted weapons
- **AND** AirMech mode SHALL show warnings for melee weapons

### Requirement: Tripod-Specific Validation Rules

The system SHALL validate tripod mech construction rules.

#### Scenario: Tripod center leg equipment

- **GIVEN** unit is TRIPOD configuration
- **WHEN** equipment requires leg mounting (tracks, talons, jump boosters)
- **THEN** equipment SHALL be distributed across all 3 legs including the center leg

#### Scenario: Tripod environmental sealing

- **GIVEN** unit is TRIPOD configuration
- **WHEN** Environmental Sealing is equipped
- **THEN** it SHALL take 1 slot in each location including CENTER_LEG, 8 slots total

#### Scenario: Tripod stealth armor

- **GIVEN** unit is TRIPOD configuration
- **WHEN** Stealth Armor is equipped
- **THEN** validator SHALL verify slots in all limb locations including CENTER_LEG

### Requirement: QuadVee-Specific Validation Rules

The system SHALL validate QuadVee construction rules.

#### Scenario: QuadVee inherits quad rules

- **GIVEN** unit is QUADVEE configuration
- **WHEN** validation runs
- **THEN** all QUAD validation rules and the QuadVee-specific rules SHALL apply

#### Scenario: QuadVee conversion equipment

- **GIVEN** unit is QUADVEE configuration
- **WHEN** conversion equipment is missing
- **THEN** validator SHALL generate ERROR

### Requirement: Configuration Change Validation

The system SHALL validate configuration changes.

#### Scenario: Configuration change equipment check

- **GIVEN** user changes unit configuration
- **WHEN** the new configuration has different equipment restrictions
- **THEN** incompatible equipment SHALL generate WARNING
- **AND** user SHALL be prompted to remove incompatible equipment

#### Scenario: Configuration change location mapping

- **GIVEN** user changes configuration (e.g., BIPED to QUAD)
- **WHEN** equipment sits in locations that are invalid in the new configuration
- **THEN** that equipment SHALL be unallocated

### Requirement: Spec Source-of-Truth Integrity

The spec-validation tooling SHALL enforce that every capability spec carries a real, non-placeholder Purpose and that every code home has exactly one authoritative capability. A spec-purpose lint check SHALL FAIL when an `openspec/specs/<capability>/spec.md` Purpose body contains the placeholder string `TBD - created by archiving`, is empty, or is a bare `TBD`. Each code home SHALL be owned by exactly one authoritative capability; any second capability describing the same code area SHALL either merge into the authoritative capability or declare its Purpose as an explicit pointer to it. Known legacy violations MAY be carried on an auditable, drainable allowlist that records the owning change, but a NEWLY introduced placeholder Purpose or undeclared duplicate owner SHALL fail the gate immediately.

#### Scenario: Placeholder Purpose fails the lint gate

- **GIVEN** a capability spec whose Purpose body contains `TBD - created by archiving`
- **WHEN** the spec-purpose lint check runs and that capability is not on the legacy allowlist
- **THEN** the check SHALL exit non-zero and name the offending capability
- **AND** a real Purpose, or addition to the auditable allowlist with its owning change, SHALL be required before the gate passes

#### Scenario: Real Purpose passes the lint gate

- **GIVEN** a capability spec whose Purpose body is a non-empty sentence that is neither `TBD` nor the archive placeholder
- **WHEN** the spec-purpose lint check runs
- **THEN** the check SHALL accept that capability with no finding

#### Scenario: Duplicate code-home owner is flagged

- **GIVEN** two capabilities that describe the same code home and neither declares its Purpose as a pointer to the other
- **WHEN** the one-spec-per-capability check runs and the pair is not on the duplicate-owner allowlist
- **THEN** the check SHALL report a duplicate-authoritative-owner violation
- **AND** the pair SHALL be resolved by merging the second capability or rewriting its Purpose as a pointer to the authoritative one before the allowlist entry is removed

#### Scenario: Allowlisted legacy violations are tracked, not silently exempt

- **GIVEN** the initial run after the guard lands, with legacy placeholder Purposes and known duplicate-owner pairs present
- **WHEN** the lint check runs in tracking mode
- **THEN** each allowlisted entry SHALL be reported as tracked source-of-truth debt with its owning change recorded
- **AND** removing an entry from the allowlist while the violation remains SHALL fail the gate, so the allowlist can only shrink as real Purposes and merges land
