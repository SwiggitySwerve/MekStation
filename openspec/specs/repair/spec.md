# Repair System Specification

**Status**: Active
**Version**: 1.1
**Last Updated**: 2026-02-13
**Dependencies**: campaign-management, unit-entity-model, equipment-database
**Affects**: campaign-ui, after-combat-report

---

## Overview

### Purpose

The Repair System manages post-battle damage assessment, repair job creation, repair bay operations, and salvage inventory for campaign units. It provides a Zustand store for repair state management with localStorage persistence, calculation functions for repair costs and time, and utilities for field repairs and salvage matching.

### Scope

**In Scope:**

- Damage assessment from battle results
- Repair job lifecycle (create → validate → execute → complete)
- Repair bay capacity and efficiency management
- Repair cost and time calculations
- Field repair mechanics (limited armor restoration)
- Salvage inventory and part matching
- Repair job validation and prioritization

**Out of Scope:**

- Battle damage application (handled by combat-resolution)
- Tech personnel skill system (handled by personnel-management)
- Part quality system (handled by campaign-finances)
- Repair UI components (handled by campaign-ui)
- Database persistence (uses localStorage via Zustand)

### Key Concepts

- **Damage Assessment**: Complete damage report for a unit including armor, structure, and component damage by location
- **Repair Job**: A collection of repair items (armor, structure, component repairs) for a single unit
- **Repair Bay**: Campaign facility with capacity and efficiency that processes repair jobs
- **Field Repair**: Limited armor restoration between missions using supplies instead of C-Bills
- **Salvage**: Recovered components from destroyed units that can offset repair costs

---

## Purpose

Defines Repair requirements for Damage Assessment, Repair Execution, Repair Costs, and Repair Queue, preserving the source-of-truth scope introduced by archived change add-repair-system.
## Requirements
### Requirement: Repair Queue

The system SHALL manage a queue of pending repairs.

#### Scenario: Add to queue

- **GIVEN** multiple damaged units
- **WHEN** the player queues repairs
- **THEN** repairs are added to the queue
- **AND** queue order determines priority

#### Scenario: Queue progression

- **GIVEN** a repair queue with items
- **WHEN** time passes (missions complete)
- **THEN** queued repairs progress
- **AND** completed repairs restore units

#### Scenario: Prioritize repairs

- **GIVEN** multiple units in queue
- **WHEN** the player reorders the queue
- **THEN** priority changes
- **AND** higher priority units repair first

### Requirement: Campaign Repair Ticket Completion
Campaign repair tickets SHALL restore their unit through the shared repair application rules and consume available required parts once when completed normally or by the GM. GM completion SHALL bypass work hours while blocking missing required parts or missing unit state. Existing matched-part semantics SHALL remain unchanged.

#### Scenario: GM completes a repair
- **GIVEN** an active ticket, its unit and sufficient parts
- **WHEN** the GM completes the ticket
- **THEN** the unit SHALL be repaired within its maximum caps and required stock consumed once
- **AND** the ticket SHALL have zero remaining hours

#### Scenario: Missing parts prevent completion
- **GIVEN** a ticket requiring unavailable parts
- **WHEN** the GM previews completion
- **THEN** the preview SHALL be blocked without changing the campaign

### Requirement: Safe Terminal Repair Ticket Pruning
Repair processing SHALL prune previously completed or cancelled tickets only when no pending or recently applied outcome references their source match. It SHALL NOT reapply repairs or consume parts during pruning and SHALL preserve the existing processed battle ledger.

#### Scenario: Old save cleanup
- **GIVEN** an old saved campaign containing many unreferenced terminal tickets
- **WHEN** it is loaded, repair processing runs and the result is saved
- **THEN** the saved queue SHALL omit those tickets without changing unit damage or parts

#### Scenario: References protect terminal tickets
- **GIVEN** terminal tickets referenced by pending or recently applied outcomes
- **WHEN** repair processing prunes the queue
- **THEN** every referenced ticket SHALL remain

#### Scenario: Reprocessing after pruning
- **GIVEN** an outcome whose repairs completed and terminal tickets were pruned
- **WHEN** that outcome is processed again
- **THEN** it SHALL NOT create duplicate tickets, repeat repairs or consume parts again

## Repair Store Architecture

---

## Calculation Functions

---

## Data Model Requirements

### Required Interfaces

The implementation MUST provide the following TypeScript interfaces:

```typescript
/**
 * Repair job status enum.
 */
enum RepairJobStatus {
  Pending = 'pending',
  InProgress = 'in_progress',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Blocked = 'blocked',
}

/**
 * A complete repair job for a unit.
 * @source src/types/repair/repairTypes.ts:IRepairJob
 */
interface IRepairJob {
  readonly id: string;
  readonly unitId: string;
  readonly unitName: string;
  readonly campaignId: string;
  readonly status: RepairJobStatus;
  readonly items: readonly IRepairItem[];
  readonly totalCost: number;
  readonly totalTimeHours: number;
  readonly timeRemainingHours: number;
  readonly priority: number;
  readonly createdAt: string;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly assignedTechId?: string;
  readonly unitQuality?: PartQuality;
}

/**
 * A single repair item (one type of repair for one location).
 * @source src/types/repair/repairTypes.ts:IRepairItem
 */
interface IRepairItem {
  readonly id: string;
  readonly type: RepairType;
  readonly location: UnitLocation;
  readonly pointsToRestore?: number;
  readonly componentName?: string;
  readonly cost: number;
  readonly timeHours: number;
  readonly selected: boolean;
}

/**
 * Repair bay configuration.
 * @source src/types/repair/repairTypes.ts:IRepairBay
 */
interface IRepairBay {
  readonly capacity: number;
  readonly efficiency: number;
  readonly activeJobs: readonly string[];
  readonly queuedJobs: readonly string[];
}

/**
 * Default repair bay for campaigns.
 * @source src/types/repair/repairTypes.ts:DEFAULT_REPAIR_BAY
 */
const DEFAULT_REPAIR_BAY: IRepairBay = {
  capacity: 2,
  efficiency: 1.0,
  activeJobs: [],
  queuedJobs: [],
};

/**
 * Complete damage assessment for a unit.
 * @source src/types/repair/repairTypes.ts:IDamageAssessment
 */
interface IDamageAssessment {
  readonly unitId: string;
  readonly unitName: string;
  readonly locationDamage: readonly ILocationDamage[];
  readonly totalArmorDamage: number;
  readonly totalArmorMax: number;
  readonly totalStructureDamage: number;
  readonly totalStructureMax: number;
  readonly allDestroyedComponents: readonly string[];
  readonly allDamagedComponents: readonly string[];
  readonly operationalPercent: number;
  readonly isDestroyed: boolean;
}

/**
 * Campaign salvage inventory.
 * @source src/types/repair/repairTypes.ts:ISalvageInventory
 */
interface ISalvageInventory {
  readonly parts: readonly ISalvagedPart[];
  readonly totalValue: number;
}

/**
 * A salvaged part.
 * @source src/types/repair/repairTypes.ts:ISalvagedPart
 */
interface ISalvagedPart {
  readonly id: string;
  readonly componentName: string;
  readonly sourceUnitName: string;
  readonly missionId: string;
  readonly condition: number;
  readonly estimatedValue: number;
  readonly quality?: PartQuality;
}

/**
 * Field repair result.
 * @source src/types/repair/repairTypes.ts:IFieldRepairResult
 */
interface IFieldRepairResult {
  readonly unitId: string;
  readonly armorRestored: Record<string, number>;
  readonly totalArmorRestored: number;
  readonly suppliesUsed: number;
  readonly wasLimited: boolean;
}

/**
 * Repair job validation result.
 * @source src/types/repair/repairTypes.ts:IRepairJobValidationResult
 */
interface IRepairJobValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly canAfford: boolean;
  readonly shortfall: number;
}
```

### Required Constants

| Constant                                       | Type   | Value | Description                              |
| ---------------------------------------------- | ------ | ----- | ---------------------------------------- |
| `REPAIR_COSTS.ARMOR_PER_POINT`                 | number | 100   | C-Bills per armor point                  |
| `REPAIR_COSTS.STRUCTURE_PER_POINT`             | number | 500   | C-Bills per structure point              |
| `REPAIR_COSTS.CRITICAL_DAMAGE_MULTIPLIER`      | number | 1.5   | Multiplier for >50% location damage      |
| `REPAIR_COSTS.ARMOR_TIME_PER_10`               | number | 1     | Hours per 10 armor points                |
| `REPAIR_COSTS.STRUCTURE_TIME_PER_POINT`        | number | 2     | Hours per structure point                |
| `REPAIR_COSTS.FIELD_REPAIR_ARMOR_PERCENT`      | number | 0.25  | Max armor restored by field repair (25%) |
| `REPAIR_COSTS.FIELD_REPAIR_SUPPLIES_PER_POINT` | number | 0.5   | Supplies per armor point                 |

### Required Functions

| Function                   | Parameters                              | Returns                    | Description                                  |
| -------------------------- | --------------------------------------- | -------------------------- | -------------------------------------------- |
| `generateRepairItems`      | assessment, armorType?, structureType?  | IRepairItem[]              | Generate repair items from damage assessment |
| `calculateTotalRepairCost` | items                                   | number                     | Sum cost of selected items                   |
| `calculateTotalRepairTime` | items                                   | number                     | Sum time of selected items                   |
| `calculateFieldRepair`     | assessment, availableSupplies           | IFieldRepairResult         | Calculate field repair results               |
| `validateRepairJob`        | job, availableCBills, availableSupplies | IRepairJobValidationResult | Validate job against resources               |
| `sortJobsByPriority`       | jobs                                    | IRepairJob[]               | Sort by priority then creation date          |
| `findMatchingSalvage`      | item, inventory                         | ISalvagedPart \| undefined | Find salvage matching repair item            |

---

## Non-Goals

This specification does NOT cover:

- **Battle damage application**: Handled by combat-resolution spec
- **Tech personnel skill system**: Handled by personnel-management spec
- **Part quality system**: Handled by campaign-finances spec
- **Repair UI components**: Handled by campaign-ui spec
- **Database persistence**: Uses localStorage via Zustand persist middleware
- **Repair animations**: Visual effects are UI concerns
- **Repair mini-games**: Gameplay mechanics beyond cost/time calculations

---
