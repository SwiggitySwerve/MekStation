## ADDED Requirements

### Requirement: Battle-specific ranged modifiers

For a BattleMech making a ranged attack the engine SHALL apply the match penalty of one or zero per effective pilot wound. A standing hull-down BattleMech target in actual partial cover SHALL receive +2 in place of ordinary cover or +3 under stacking. The settings SHALL leave other families, uncovered posture, base skills and other rolls unchanged. Forecast, C3, map, known AI shots, declarations, simulation and resolution SHALL use the same contributions.

#### Scenario: Two wounds and a covered hull-down target

- **WHEN** the base number is four with no other modifiers
- **THEN** the required number is eight by default, six with zero penalty, nine with stacking and seven with both alternatives
- **AND** a roll of seven misses the default and hits with both alternatives

#### Scenario: A crew modifier and weather apply together

- **WHEN** rain affects a shot by a vehicle with a commander hit or a fighter with pilot hits
- **THEN** the forecast and resolution count the crew modifier exactly once alongside the environmental modifiers
- **AND** the BattleMech wound setting has no effect on those contributions

## MODIFIED Requirements

### Requirement: Pilot Wound Modifier

The system SHALL use the battle's ranged penalty for each effective BattleMech pilot wound. [MekStation v1](../../../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings) defaults to +1. Selecting zero leaves base gunnery and non-ranged rolls unchanged. [Pain Resistance](../../../../specs/spa-combat-integration/spec.md#requirement-misc-spa--pain-resistance) SHALL leave the wound count for this calculation unchanged.

#### Scenario: Default wound penalty

- **WHEN** the battle uses the default and the attacking BattleMech pilot has one or three wounds
- **THEN** the modifier SHALL be +1 or +3 respectively

#### Scenario: Pain Resistance leaves the ranged penalty unchanged

- **WHEN** a BattleMech pilot with two wounds and Pain Resistance fires
- **THEN** the modifier SHALL be +2 by default and absent at zero
