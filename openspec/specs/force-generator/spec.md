# force-generator Specification

## Purpose

Defines the force generator's unit-count fallback when a BV budget cannot be met.

## Requirements
### Requirement: UnitCount Fallback Retry at High BV

The force generator SHALL retry once at `unitCount + 1` when the requested `unitCount` throws `BudgetUnsatisfiableError` for the BV budget, unless `exactUnitCount: true`. In that case it SHALL re-throw the original error.

#### Scenario: Unsatisfiable budget retries with one extra unit

- **GIVEN** `unitCount: 2, bvBudget: 10000` and no catalog pair within tolerance
- **THEN** the generator SHALL retry once at `unitCount: 3`
- **AND** SHALL return a force within budget

#### Scenario: Opt-out option preserves strict matching

- **GIVEN** `{ unitCount: 2, bvBudget: 10000, exactUnitCount: true }`
- **THEN** the generator SHALL NOT retry and SHALL re-throw the original error

#### Scenario: PT-010 case succeeds after fix

- **GIVEN** matrix configs `10k_default-vs-default_regular_{r12,r20}.json`
- **THEN** both SHALL produce valid forces and run to completion
