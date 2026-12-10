# construction-services Specification Delta

## REMOVED Requirements

### Requirement: Calculate Cost

**Reason**: Decision D-g15 retires the unported BattleMech C-Bill cost formula
(`CalculationService.calculateCost` diverged ~4x from MegaMek's `MekCostCalculator`).
Unit C-Bill cost will be re-introduced when the MegaMek cost calculators are ported.

## ADDED Requirements

### Requirement: Unit C-Bill Cost Deferred Until MegaMek Port

Unit C-Bill cost SHALL NOT be computed by construction services or unit handlers until the MegaMek cost calculators are ported.

**Rationale**: Omitting unit cost prevents inaccurate figures from appearing in record-sheet exports or unit UI until the parity port lands.

**Priority**: Medium

#### Scenario: CalculationService does not expose unported unit cost

- **GIVEN** a complete mech build
- **WHEN** `CalculationService` is inspected or used for record-sheet preview projection
- **THEN** `CalculationService` SHALL NOT expose `calculateCost`
- **AND** the record-sheet preview projection and extracted sheet header SHALL omit `cost` (absent = not calculated, never `0`)
