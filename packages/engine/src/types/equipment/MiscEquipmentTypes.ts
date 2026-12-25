/**
 * Miscellaneous Equipment Type Definitions
 *
 * Type definitions for heat sinks, jump jets, movement enhancements, and other misc equipment.
 *
 * NOTE: Actual equipment data is now loaded from JSON files at runtime.
 * This file only contains type exports and empty arrays for backwards compatibility.
 */

import type { IEquipmentItemBase } from './EquipmentItem';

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
export interface IMiscEquipment extends IEquipmentItemBase {
  readonly category: MiscEquipmentCategory;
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
