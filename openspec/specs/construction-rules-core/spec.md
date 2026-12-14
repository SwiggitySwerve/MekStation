# construction-rules-core Specification

## Purpose

Defines Construction Rules Core requirements for Construction Sequence, Weight Budget, Minimum Requirements, and Maximum Limits, preserving the source-of-truth scope introduced by archived change implement-phase2-construction.

## Requirements

### Requirement: Construction Sequence

The system SHALL implement 12-step construction sequence.

#### Scenario: Construction steps

- **WHEN** constructing a BattleMech
- **THEN** follow: tonnage → structure → engine → gyro → cockpit → heat sinks → armor → weapons → equipment → slots → weight → finalize

### Requirement: Weight Budget

Total component weight SHALL stay within the BattleMech's declared tonnage.

#### Scenario: Weight validation

- **WHEN** comparing total component weight with declared tonnage
- **THEN** excess weight SHALL produce an error
- **AND** unused tonnage SHALL produce a warning and SHALL NOT by itself invalidate the design

The warning is MekStation feedback. The [reference settings](../../../config/reference-policy/expected-reference-policy.json) disable rejection for unused tonnage. See MegaMek `48fcb2f64`, `TestMek.java:1814–1821`, `TestEntity.java:1064,1078–1094` and `TestXMLOption.java:64,158–159`.

### Requirement: Minimum Requirements

All mechs SHALL meet minimum requirements.

#### Scenario: Minimum heat sinks

- **WHEN** validating heat sinks
- **THEN** total MUST be >= 10
- **OR** total MUST be >= heat-generating weapons if higher

### Requirement: Maximum Limits

Component limits SHALL be enforced.

#### Scenario: Armor maximum

- **WHEN** validating armor
- **THEN** total SHALL not exceed maximum (2× structure per location)

#### Scenario: Slot maximum

- **WHEN** validating critical slots
- **THEN** total SHALL not exceed 78 available slots

### Requirement: BattleMech Tonnage Classes

The system SHALL recognize distinct BattleMech tonnage classes with different construction constraints.

#### Scenario: Standard BattleMech tonnage

- **WHEN** creating a standard BattleMech
- **THEN** tonnage MUST be between 20 and 100 tons
- **AND** tonnage MUST be a multiple of 5

#### Scenario: Ultralight BattleMech tonnage

- **WHEN** creating an ultralight BattleMech
- **THEN** tonnage MUST be between 10 and 15 tons
- **AND** special construction rules apply
- **AND** rules level MUST be Experimental or higher

#### Scenario: Superheavy BattleMech tonnage

- **WHEN** creating a superheavy BattleMech
- **THEN** tonnage MUST be between 105 and 200 tons
- **AND** special construction rules apply
- **AND** rules level MUST be Experimental or higher

### Requirement: Engine Rating by Unit Type

The system SHALL enforce engine rating limits based on unit type.

#### Scenario: BattleMech engine rating limit

- **GIVEN** a standard BattleMech (20-100 tons)
- **WHEN** validating engine rating
- **THEN** rating MUST NOT exceed 400
- **AND** rating = Tonnage × Walk MP (max 4 Walk MP practical)

#### Scenario: Vehicle engine rating limit

- **GIVEN** a combat vehicle
- **WHEN** validating engine rating
- **THEN** rating MAY be up to 500
- **AND** higher ratings are feasible due to different weight fractions

### Requirement: BattleMech Location Name Mapping

The system SHALL provide bidirectional mapping between full location names and standard abbreviations.

**Source**: `src/utils/locationUtils.ts#getLocationShorthand`
**Source**: `src/utils/locationUtils.ts#getLocationFullName`

#### Scenario: Location shorthand lookup

- **GIVEN** a full location name (e.g., "Center Torso")
- **WHEN** requesting shorthand via `getLocationShorthand()`
- **THEN** return standard abbreviation ("CT")
- **AND** support all 12 locations via `LOCATION_SHORTCUTS`: Head HD, Center Torso CT, Left/Right Torso LT/RT, Left/Right Arm LA/RA, Left/Right Leg LL/RL, and quad Front Left/Front Right/Rear Left/Rear Right Leg FLL/FRL/RLL/RRL

#### Scenario: Location full name reverse lookup

- **GIVEN** a shorthand abbreviation (e.g., "CT")
- **WHEN** requesting full name via `getLocationFullName()`
- **THEN** return full location name ("Center Torso")
- **AND** support all 12 locations including quad mech legs

#### Scenario: Unknown location handling

- **GIVEN** an unknown location name or shorthand
- **WHEN** requesting conversion
- **THEN** return the input string unchanged (passthrough behavior)
- **AND** do not throw errors or return null

### Requirement: UI Layout Constants

The system SHALL define centralized layout constants for responsive design and z-index layering.

**Source**: `src/constants/layout.ts#SIDEBAR`
**Source**: `src/constants/layout.ts#Z_INDEX`

#### Scenario: Sidebar dimension constants

- **WHEN** accessing `SIDEBAR` constants
- **THEN** provide `as const` `COLLAPSED_WIDTH: 64` (pixels, Tailwind w-16)
- **AND** provide `EXPANDED_WIDTH: 224` (pixels, Tailwind w-56)
- **AND** provide Tailwind margin classes: `MARGIN_COLLAPSED: 'lg:ml-16'`, `MARGIN_EXPANDED: 'lg:ml-56'`
- **AND** provide Tailwind width classes: `WIDTH_COLLAPSED: 'w-16'`, `WIDTH_EXPANDED: 'w-56'`

#### Scenario: Z-index layer constants

- **WHEN** accessing `Z_INDEX` constants
- **THEN** provide nine `as const` layers in steps of 10 from BASE (0) to TOAST (80)
- **AND** include: BASE, DROPDOWN, STICKY, SIDEBAR_DESKTOP, MOBILE_NAV, SIDEBAR_MOBILE, MODAL, TOOLTIP, TOAST
- **AND** ensure higher values render above lower values

## Non-Goals

- Location damage tracking (see `damage-system` spec)
- Location-specific armor allocation (see `armor-system` spec)
- Responsive breakpoint detection logic (see `mobile-interaction-patterns` spec)
- Animation timing implementation (see `theming-appearance-system` spec)
