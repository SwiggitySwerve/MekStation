# data-integrity-validation Specification

## Purpose

Defines Data Integrity Validation requirements for Referential Integrity, Data Consistency, and Version Compatibility, preserving the source-of-truth scope introduced by archived change implement-phase5-data-models.

## Requirements

### Requirement: Referential Integrity

Data references SHALL be validated.

#### Scenario: Component references

- **WHEN** validating unit data
- **THEN** all component references MUST exist in database
- **AND** tech base compatibility MUST be valid
- **AND** era availability MUST be valid

### Requirement: Data Consistency

Data values SHALL be internally consistent.

#### Scenario: Weight consistency

- **WHEN** validating unit data
- **THEN** component weights MUST meet the unit family's budget. Apply the [BattleMech weight budget](../construction-rules-core/spec.md#requirement-weight-budget) for BattleMechs.
- **AND** slot allocations MUST not exceed limits
- **AND** armor values MUST not exceed maximums

### Requirement: Version Compatibility

Data format versions SHALL be handled.

#### Scenario: Version migration

- **WHEN** loading older format data
- **THEN** system SHALL detect version
- **AND** system SHALL apply migrations as needed
- **AND** system SHALL preserve data integrity through migration
