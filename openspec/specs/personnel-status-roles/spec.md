# personnel-status-roles Specification

## Purpose

Defines personnel statuses and roles: the status set and its behavioral helpers, transition validation, the role set, role categories and base salaries.

## Requirements

### Requirement: Personnel Status Enum Expansion

The system SHALL provide 37 `PersonnelStatus` values in 5 categories: Active/Employed (6), Absent (3), Departed (9), Dead (14 causes) and Other (1). The original 10 (ACTIVE, WOUNDED, KIA, MIA, RETIRED, ON_LEAVE, POW, AWOL, DESERTED, STUDENT) remain unchanged.

#### Scenario: All 37 statuses are defined

- **THEN** 37 distinct statuses exist

#### Scenario: Backward compatibility with existing 10 statuses

- **THEN** the original 10 values remain valid and unchanged

### Requirement: Status Behavioral Rules

The system SHALL provide `isAbsent`, `isSalaryEligible`, `isDead`, `isDepartedUnit` and `getNotificationSeverity` for status-based behavior.

#### Scenario: Absent statuses are identified

- **THEN** `isAbsent(ON_LEAVE)` is true

#### Scenario: Salary eligible statuses are identified

- **THEN** `isSalaryEligible(ACTIVE)` is true

#### Scenario: Death statuses are identified

- **THEN** `isDead(KIA)` is true

### Requirement: Status Transition Validation

The system SHALL validate status transitions with `isValidTransition`. A valid transition returns side effects: clear assignments, set dates (such as `setDateOfDeath` on death) and trigger events.

#### Scenario: Valid transition is allowed

- **THEN** ACTIVE → WOUNDED is valid

#### Scenario: Invalid transition is prevented

- **THEN** KIA → ACTIVE is invalid

#### Scenario: Death transition sets dateOfDeath

- **THEN** ACTIVE → KIA includes `setDateOfDeath`

### Requirement: Personnel Role Enum Expansion

The system SHALL provide 45 `CampaignPersonnelRole` values in 3 categories: Combat (14), Support (11) and Civilian (~20). The original 10 (PILOT, AEROSPACE_PILOT, VEHICLE_DRIVER, TECH, DOCTOR, MEDIC, ADMIN, SUPPORT, SOLDIER, UNASSIGNED) remain unchanged.

#### Scenario: All 45 roles are defined

- **THEN** 45 distinct roles exist

#### Scenario: Backward compatibility with existing 10 roles

- **THEN** the original 10 values remain valid and unchanged

### Requirement: Role Category Helpers

The system SHALL provide `isCombatRole`, `isSupportRole` and `isCivilianRole`.

#### Scenario: Combat roles are identified

- **THEN** `isCombatRole(PILOT)` is true

#### Scenario: Support roles are identified

- **THEN** `isSupportRole(TECH)` is true

#### Scenario: Civilian roles are identified

- **THEN** `isCivilianRole(ADMINISTRATOR)` is true

### Requirement: Role Base Salary Mapping

The system SHALL return a numeric base salary from `getBaseSalary(role)` for all 45 roles. Combat roles pay more than civilian ones.

#### Scenario: Each role has base salary

- **THEN** every role returns a number

#### Scenario: Combat roles have higher base salaries

- **THEN** PILOT > LABORER
