import type { ITemporalEntity } from '@/types/core/ITemporalEntity';
/**
 * Miscellaneous Equipment Type Definitions
 *
 * Type definitions for heat sinks, jump jets, movement enhancements, and other misc equipment.
 *
 * NOTE: Actual equipment data is now loaded from JSON files at runtime.
 * This file only contains type exports and empty arrays for backwards compatibility.
 */

import type { EquipmentFlag } from '../enums/EquipmentFlag';
import type { RulesLevel } from '../enums/RulesLevel';
import type { TechBase } from '../enums/TechBase';
import type { UnitType } from '../unit/BattleMechInterfaces';

/**
 * Misc equipment category
 */
export enum MiscEquipmentCategory {
  HEAT_SINK = 'Heat Sink',
  JUMP_JET = 'Jump Jet',
  MOVEMENT = 'Movement Enhancement',
  DEFENSIVE = 'Defensive',
  MYOMER = 'Myomer',
  INDUSTRIAL = 'Industrial',
  MISCELLANEOUS = 'Miscellaneous',
  UNKNOWN = 'Unknown',
}

/**
 * Misc equipment interface
 */
export interface IMiscEquipment extends Pick<
  ITemporalEntity,
  'introductionYear' | 'extinctionYear' | 'reintroductionYear'
> {
  readonly id: string;
  readonly name: string;
  readonly category: MiscEquipmentCategory;
  readonly techBase: TechBase;
  /** Present when the other technology may use the item too. */
  readonly sharedTechBase?: true;
  readonly rulesLevel: RulesLevel;
  readonly weight: number;
  readonly criticalSlots: number;
  readonly costCBills: number;
  readonly battleValue: number;
  readonly special?: readonly string[];
  /** ID for variable equipment formula lookup in FormulaRegistry */
  readonly variableEquipmentId?: string;

  /**
   * Unit types that can mount this equipment.
   * Critical for items like jump jets (mech vs vehicle variants), MASC, etc.
   */
  readonly allowedUnitTypes?: readonly UnitType[];

  /**
   * Equipment flags defining behavior and properties.
   * Used to identify equipment type (JUMP_JET, MASC, TSM, etc.) and behaviors.
   * @see EquipmentFlag
   */
  readonly flags?: readonly EquipmentFlag[];

  /**
   * Locations where this equipment can be mounted.
   * If undefined, equipment can be mounted in any valid location for the unit type.
   */
  readonly allowedLocations?: readonly string[];
}

// ============================================================================
// MISC EQUIPMENT DATA - DEPRECATED
// All data now loaded from JSON files via EquipmentLookupService
// ============================================================================

/**
 * @deprecated Hardcoded equipment data removed. Use EquipmentLookupService instead.
 */
export const HEAT_SINKS: readonly IMiscEquipment[] = [] as const;

/**
 * @deprecated Hardcoded equipment data removed. Use EquipmentLookupService instead.
 */
export const JUMP_JETS: readonly IMiscEquipment[] = [] as const;

/**
 * All misc equipment combined
 * @deprecated Use EquipmentLookupService.getAllMiscEquipment() instead.
 */
export const ALL_MISC_EQUIPMENT: readonly IMiscEquipment[] = [] as const;

/**
 * Get misc equipment by ID
 * @deprecated Use EquipmentLookupService.getById() instead.
 */
export function getMiscEquipmentById(id: string): IMiscEquipment | undefined {
  return ALL_MISC_EQUIPMENT.find((e) => e.id === id);
}
