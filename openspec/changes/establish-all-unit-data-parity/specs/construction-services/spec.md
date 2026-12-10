## REMOVED Requirements

### Requirement: Create Empty Mech

**Reason**: `MechBuilderService` had no production caller; it is retired (row 2.2.21).
**Migration**: The editor builds new units through the unit stores (`createDefaultUnitState`); there is no service replacement.

### Requirement: Create Mech from Template

**Reason**: `MechBuilderService` had no production caller; it is retired (row 2.2.21).
**Migration**: Units open for editing through `UnitLoaderService.mapToUnitState`; there is no service replacement.

### Requirement: Apply Changes

**Reason**: `MechBuilderService` had no production caller; it is retired (row 2.2.21).
**Migration**: The unit stores apply edits; engine rating comes from `calculateEngineRating` in `src/utils/construction/engineCalculations.ts`.

### Requirement: Set Engine

**Reason**: `MechBuilderService` had no production caller, and its walk × tonnage copy ignored the cockpit; it is retired (row 2.2.21).
**Migration**: Engine rating comes from `calculateEngineRating(tonnage, walkMP, cockpitType)` in `src/utils/construction/engineCalculations.ts`.

### Requirement: Set Armor Allocation

**Reason**: `MechBuilderService` had no production caller; it is retired (row 2.2.21).
**Migration**: The unit stores own armor edits; `ValidationService` keeps the armor-limit validation requirement.

### Requirement: Add Equipment

**Reason**: `MechBuilderService` had no production caller; it is retired (row 2.2.21).
**Migration**: The unit stores own equipment placement; there is no service replacement.

### Requirement: Remove Equipment

**Reason**: `MechBuilderService` had no production caller; it is retired (row 2.2.21).
**Migration**: The unit stores own equipment removal; there is no service replacement.
