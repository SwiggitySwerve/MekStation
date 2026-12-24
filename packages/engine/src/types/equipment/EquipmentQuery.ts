/**
 * Equipment Query and Calculation Types
 *
 * Domain types for equipment filtering, context, and property calculations.
 */

import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { TechBase } from '@/types/enums/TechBase';
import type { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

/**
 * Equipment filter criteria for combined queries
 */
export interface IEquipmentQueryCriteria {
  readonly category?: EquipmentCategory;
  readonly techBase?: TechBase;
  readonly year?: number;
  readonly nameQuery?: string;
  readonly rulesLevel?: RulesLevel;
  readonly maxWeight?: number;
  readonly maxSlots?: number;
}

/**
 * Context for variable equipment calculations
 */
export interface IVariableEquipmentContext {
  /** Quad chassis for spreadable physical equipment sizing (default: biped). */
  readonly isQuad?: boolean;
  readonly tonnage?: number;
  readonly engineRating?: number;
  readonly engineWeight?: number;
  readonly directFireWeaponTonnage?: number;
  readonly techBase?: TechBase;
}

/**
 * Calculated equipment properties
 */
export interface ICalculatedEquipmentProperties {
  readonly weight: number;
  readonly criticalSlots: number;
  /** Absent when the context lacks a field the price is made from. */
  readonly costCBills?: number;
  /** Damage for physical weapons (optional) */
  readonly damage?: number;
}
