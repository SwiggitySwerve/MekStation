/**
 * Refit Order Model — a changed design for an owned campaign unit
 *
 * An `IRefitOrder` describes a target configuration for an owned campaign
 * unit, modelled on the repair-ticket pipeline: it carries an hour budget
 * (`estimatedHours`) consumed per day by the refit processor and a status
 * lifecycle (`proposed → in-progress → completed`, plus `cancelled`).
 *
 * Refit deliberately reuses — never reimplements — the existing
 * construction validation. A `proposed` order only advances to
 * `in-progress` once its `targetConfiguration` passes
 * `validateConstruction`.
 *
 * @module types/campaign/Refit
 */

import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';
import type { ICriticalSlotEntry } from '@/utils/gameplay/criticalHitResolution/types';

import type { IPartsInventoryItem } from './PartsInventory';
import type { IUnitMaxState } from './UnitCombatState';

// =============================================================================
// Refit Class
// =============================================================================

/**
 * How big a refit is, as MekHQ grades it: `Omni` for pods only, then A to F.
 * `refitWork.ts` owns the grading. The last three are from before that; orders
 * saved with them keep their class, price and time.
 */
export enum RefitClass {
  Omni = 'omni',
  A = 'class-a',
  B = 'class-b',
  C = 'class-c',
  D = 'class-d',
  E = 'class-e',
  F = 'class-f',
  EquipmentSwap = 'equipment-swap',
  VariantUpgrade = 'variant-upgrade',
  ChassisConversion = 'chassis-conversion',
}

/**
 * Lifecycle status of a refit order.
 *
 * - `proposed` — created, not yet validated against construction rules
 * - `in-progress` — construction-validated, tech-hours being consumed
 * - `completed` — hour budget met, target configuration applied
 * - `cancelled` — abandoned by the player before completion
 */
export type RefitStatus =
  | 'proposed'
  | 'in-progress'
  | 'completed'
  | 'cancelled';

// =============================================================================
// Target Design
// =============================================================================

/** The library design a refit order was saved with, at an exact version. */
export interface ISavedRefitDesign {
  readonly unitRef: string;
  readonly sourceVersion: number;
  readonly chassis: string;
  readonly variant: string;
}

/** One critical slot of a design and the part that fills it. */
export type RefitDesignPart = Pick<
  ICriticalSlotEntry,
  'slotIndex' | 'componentType' | 'componentName' | 'weaponId' | 'ammoBinId'
> & {
  readonly location: string;
  /** Set when the design before the refit had another part or none here. */
  readonly added?: true;
};

/** The complete unit a refit produces: weapons, armor placement and all. */
export interface IRefitTargetDesign extends ISavedRefitDesign {
  /** Full-health points of the design, for repairs after the refit. */
  readonly limits: IUnitMaxState;
  /**
   * What fills each critical slot, so the refit can tell which damaged parts
   * it removed. Orders from before this was recorded keep all damaged parts.
   */
  readonly parts?: readonly RefitDesignPart[];
}

// =============================================================================
// Refit Order
// =============================================================================

/** Something a refit puts into stores when it is done. */
export interface IRefitSpare {
  /** Its name and id say what it fits (`spareSystem.ts`). */
  readonly partId: string;
  readonly partName: string;
  readonly quantity: number;
  /** What it was on the unit: a part damaged by then is not kept. */
  readonly system?: 'gyro' | 'cockpit' | 'frame';
  readonly location?: string;
  /** Points of a whole frame. */
  readonly structure?: number;
}

/**
 * A refit order for an owned campaign unit.
 *
 * The `targetConfiguration` is the full target unit build — produced by
 * the existing construction tooling, not by refit. `estimatedCost` and
 * `estimatedHours` are fixed when the order is committed;
 * `hoursCompleted` advances each day until it reaches `estimatedHours`.
 */
export interface IRefitOrder {
  /** Unique identifier for this refit order. */
  readonly id: string;

  /** The owned campaign unit being refit. */
  readonly unitId: string;

  /**
   * The full target unit configuration the refit converts the unit to.
   * Stored as a `MechBuildConfig` so the construction-validation gate can
   * run against it directly.
   */
  readonly targetConfiguration: MechBuildConfig;

  /**
   * The design the unit becomes. Absent on orders from before designs were
   * recorded; those cannot be finished, because the build configuration does
   * not say where weapons and armor go.
   */
  readonly targetDesign?: IRefitTargetDesign;

  /** The class of the refit's biggest change. */
  readonly refitClass: RefitClass;

  /** C-bills for the parts it fits, fixed at commit time. */
  readonly estimatedCost: number;

  /** C-bills paid when work was ordered. Absent on orders that were free. */
  readonly price?: number;

  /**
   * What the order took from stores instead of buying it. Goes back when the
   * order is cancelled before work starts. Absent when it took nothing.
   */
  readonly storedParts?: readonly IPartsInventoryItem[];
  /** What goes into stores when the work is done. Absent in older orders. */
  readonly toStores?: readonly IRefitSpare[];
  /** The finished work costs the unit a quality level. Absent in older orders. */
  readonly costsQuality?: true;

  /**
   * What the technician's roll at the end adds for the class (`refitCheck.ts`).
   * An order without it finishes without a roll, as older orders do.
   */
  readonly difficulty?: number;
  /** The roll failed: the hours started over and the next end needs no roll. */
  readonly failedCheck?: true;

  /** Estimated tech-hours, fixed at commit time. */
  readonly estimatedHours: number;

  /** Tech-hours consumed so far by the refit processor. */
  readonly hoursCompleted: number;

  /** Current lifecycle status. */
  readonly status: RefitStatus;

  /** Creation timestamp (ISO 8601). */
  readonly createdAt: string;

  /** The campaign day it finished on (ISO 8601). Absent in older orders. */
  readonly completedOn?: string;

  /**
   * Construction-validation errors surfaced when a `proposed → in-progress`
   * advance was blocked by an invalid target. Absent on a valid order.
   */
  readonly validationErrors?: readonly string[];
}
