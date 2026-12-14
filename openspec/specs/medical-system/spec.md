# medical-system Specification

## Purpose

Defines healing rules: the three selectable medical systems (Standard, Advanced, Alternate), doctor capacity, natural healing and surgery for permanent injuries.

## Requirements
### Requirement: Medical System Selection

The system SHALL support three selectable medical systems via `medicalSystem`: STANDARD (doctor Medicine 2d6 vs TN), ADVANCED (d100 with fumble/critical thresholds) and ALTERNATE (attribute check: BODY, or Surgery).

#### Scenario: Standard system selected

- **THEN** healing uses the doctor's Medicine check, 2d6 vs TN

#### Scenario: Advanced system selected

- **THEN** healing uses a d100 roll with fumble/critical thresholds

#### Scenario: Alternate system selected

- **THEN** healing uses an attribute check (BODY or Surgery)

### Requirement: Standard Medical System

The system SHALL roll 2d6 against the doctor's Medicine skill: success (roll ≥ TN) heals the injury (`daysToHeal` → 0), and failure leaves it unchanged. Medicine SHALL be read from the doctor's roster model, never a hardcoded constant. With `tougherHealing`, TN rises by max(0, injuries − 2). The shorthanded modifier SHALL be a positive TN penalty derived from the doctor's assigned patient load when it exceeds capacity, never a flat zero.

#### Scenario: Doctor success heals injury

- **THEN** Medicine 7, roll ≥ 7: `daysToHeal` becomes 0

#### Scenario: Doctor failure waits

- **THEN** Medicine 7, roll ≤ 6: `daysToHeal` is unchanged

#### Scenario: Tougher healing modifier applies

- **THEN** 4 injuries with `tougherHealing`: TN +2

#### Scenario: Doctor skill is sourced from the roster model

- **GIVEN** green and elite doctors with different recorded Medicine, same injury and seed
- **THEN** each check SHALL use that doctor's recorded value
- **AND** the outcomes SHALL differ.

#### Scenario: Shorthanded doctor incurs a target-number penalty

- **GIVEN** a doctor over capacity
- **THEN** the shorthanded modifier SHALL be a positive penalty derived from patient load, not zero.

### Requirement: Advanced Medical System

The system SHALL roll d100 against experience-based thresholds. A roll at or below the fumble threshold (Green 50) worsens the injury by 20% or +5 days. A roll at or above the critical threshold (Elite 80) cuts `daysToHeal` by 10%. An untreated patient has a 30% daily chance of worsening by +20% time.

#### Scenario: Fumble worsens injury

- **THEN** Green doctor, roll ≤ 50: `daysToHeal` rises by 20% or +5 days

#### Scenario: Critical success reduces time

- **THEN** Elite doctor, roll ≥ 80: `daysToHeal` falls by 10%

#### Scenario: Untreated injury worsens

- **THEN** no doctor: 30% daily chance of +20% time

### Requirement: Alternate Medical System

The system SHALL compute margin = 2d6 − (attribute + penalty), e.g. BODY 8. A positive margin heals the injury; a margin of −1 to −5 extends healing time; −6 or worse makes the injury permanent.

#### Scenario: Positive margin heals

- **THEN** margin > 0: healed

#### Scenario: Margin -1 to -5 extends time

- **THEN** margin −1 to −5: healing time extended

#### Scenario: Margin ≤ -6 makes permanent

- **THEN** margin ≤ −6: permanent

### Requirement: Doctor Capacity Management

The system SHALL give doctors a base capacity of 25 patients. With `doctorsUseAdministration`, capacity is 25 + floor(Admin × 25 × 0.2). A doctor over capacity takes a TN penalty.

#### Scenario: Base capacity is 25 patients

- **THEN** no Admin skill: capacity 25

#### Scenario: Admin skill increases capacity

- **THEN** Admin 5: 25 + floor(5 × 25 × 0.2) = 50

#### Scenario: Overloaded doctor gets penalty

- **THEN** 30 patients at capacity 25: TN penalty applies

### Requirement: Natural Healing

The system SHALL heal patients without a doctor more slowly: a check every `naturalHealingWaitingPeriod` days (default 7). In the Alternate system the check uses the patient's BODY instead of a doctor skill.

#### Scenario: Natural healing waits longer

- **THEN** checks occur every `naturalHealingWaitingPeriod` days (default 7)

#### Scenario: Natural healing uses patient attributes

- **THEN** in Alternate, the patient's BODY replaces doctor skill

### Requirement: Surgery for Permanent Injuries

The system SHALL allow surgery on a permanent injury with margin = 2d6 − (Medicine + 2). A margin ≥ 4 removes the permanent flag so the injury heals normally. A margin of 0–3 installs a prosthetic, which removes the skill modifier and adds an attribute penalty of −1. A negative margin leaves the injury unchanged.

#### Scenario: Surgery margin ≥ 4 removes permanent

- **THEN** Medicine 8, 2d6 − 10 ≥ 4: permanent flag removed

#### Scenario: Surgery margin 0-3 installs prosthetic

- **THEN** margin 0–3: prosthetic installed (skill modifier removed, attribute −1)

#### Scenario: Surgery failure leaves unchanged

- **THEN** margin < 0: still permanent
