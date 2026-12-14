# environmental-combat-modifiers Specification

## Purpose

Defines environmental combat modifiers: light, precipitation, fog, snow and wind to-hit; temperature and atmosphere heat dissipation; gravity on jump and fall damage; combined calculations and session defaults.

## Requirements

### Requirement: Light Condition Modifiers

All attacks SHALL get a light modifier: night +2, dawn/dusk +1, daylight none.

#### Scenario: Night combat modifier

- **WHEN** combat is at night
- **THEN** all attacks SHALL get +2

#### Scenario: Dawn/dusk combat modifier

- **WHEN** combat is at dawn or dusk
- **THEN** all attacks SHALL get +1

#### Scenario: Normal daylight no modifier

- **WHEN** combat is in daylight
- **THEN** no light modifier SHALL apply

### Requirement: Precipitation Modifiers

Light rain SHALL give all attacks +1; heavy rain +2 and reduced maximum visibility.

#### Scenario: Light rain modifier

- **WHEN** it rains lightly
- **THEN** all attacks SHALL get +1

#### Scenario: Heavy rain modifier

- **WHEN** it rains heavily
- **THEN** all attacks SHALL get +2 and max visibility SHALL be reduced

### Requirement: Fog Modifiers

Light fog SHALL give all attacks +1; heavy fog +2 and reduced maximum visibility.

#### Scenario: Light fog modifier

- **WHEN** combat is in light fog
- **THEN** all attacks SHALL get +1

#### Scenario: Heavy fog modifier

- **WHEN** combat is in heavy fog
- **THEN** all attacks SHALL get +2 and max visibility SHALL be reduced

### Requirement: Snow Modifiers

Snowfall SHALL give all attacks +1 and raise movement costs per terrain-system snow rules.

#### Scenario: Snowfall combat modifier

- **WHEN** snow falls
- **THEN** all attacks SHALL get +1 and movement costs SHALL rise per terrain-system

### Requirement: Wind Modifiers

Moderate wind SHALL give missile attacks +1; strong wind +2 and −2 jump MP.

#### Scenario: Moderate wind affects missiles

- **WHEN** wind is moderate
- **THEN** missile attacks SHALL get +1

#### Scenario: Strong wind affects missiles and jump

- **WHEN** wind is strong
- **THEN** missile attacks SHALL get +2 and jump SHALL drop 2 MP

### Requirement: Extreme Temperature Effects

Extreme heat SHALL reduce dissipation by 2 effective heat sinks; extreme cold SHALL improve it by 2; normal temperature none.

#### Scenario: Normal temperature no modifier

- **WHEN** temperature is normal
- **THEN** no temperature modifier SHALL apply

#### Scenario: Extreme heat reduces cooling

- **WHEN** heat is extreme
- **THEN** dissipation SHALL drop by 2 heat sinks

#### Scenario: Extreme cold improves cooling

- **WHEN** cold is extreme
- **THEN** dissipation SHALL rise by 2 heat sinks

### Requirement: Atmosphere Conditions

Atmosphere SHALL modify dissipation: standard none, thin −2, trace −4, vacuum (space or airless moon) −4 effective heat sinks.

#### Scenario: Standard atmosphere no modifier

- **WHEN** atmosphere is standard
- **THEN** no modifier SHALL apply

#### Scenario: Thin atmosphere reduces cooling

- **WHEN** atmosphere is thin
- **THEN** dissipation SHALL drop by 2

#### Scenario: Trace atmosphere severely reduces cooling

- **WHEN** atmosphere is trace
- **THEN** dissipation SHALL drop by 4

#### Scenario: Vacuum severely reduces cooling

- **WHEN** combat is in vacuum
- **THEN** dissipation SHALL drop by 4

### Requirement: Gravity Effects

In non-1.0g gravity, jump MP SHALL be `round(baseJumpMP / gravity)` and fall damage `round(baseDamage × gravity)`; at 1.0g neither changes.

#### Scenario: Standard gravity no modifier

- **WHEN** gravity is 1.0g
- **THEN** jump and fall damage SHALL be unmodified

#### Scenario: Low gravity increases jump distance

- **WHEN** gravity is below 1.0g
- **THEN** jump SHALL be `round(baseJumpMP / gravity)`; 0.5g turns 6 MP into 12

#### Scenario: High gravity reduces jump distance

- **WHEN** gravity is above 1.0g
- **THEN** jump SHALL be `round(baseJumpMP / gravity)`; 2.0g turns 6 MP into 3

#### Scenario: Gravity affects fall damage

- **WHEN** a unit falls in non-standard gravity
- **THEN** damage SHALL be `round(baseDamage × gravity)`; 2.0g turns 10 into 20

### Requirement: Combined Environmental Calculations

The system SHALL provide functions combining to-hit modifiers (light, precipitation, fog, wind for missiles only) into a display array of details, and atmosphere plus temperature into a net dissipation adjustment.

#### Scenario: Calculate all to-hit modifiers

- **WHEN** to-hit modifiers are calculated
- **THEN** light, precipitation, fog and wind (missiles only) SHALL combine and return as a details array

#### Scenario: Calculate total heat dissipation modifier

- **WHEN** dissipation is calculated
- **THEN** atmosphere and temperature SHALL combine into a net adjustment; thin (−2) + extreme heat (−2) = −4

### Requirement: Environmental Conditions in Game State

Session configuration SHALL store light, precipitation, fog, wind, temperature, gravity and atmosphere, defaulting to daylight, none, none, none, normal, 1.0g and standard.

#### Scenario: Environmental conditions set at game start

- **WHEN** a session initializes
- **THEN** all seven conditions SHALL be configurable with those defaults
