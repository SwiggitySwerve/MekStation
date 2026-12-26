/**
 * Electronics Equipment Type Definitions
 *
 * Type definitions for electronic warfare, targeting, and C3 systems.
 *
 * NOTE: Actual electronics data is now loaded from JSON files at runtime.
 * This file only contains type exports and empty arrays for backwards compatibility.
 */

import type { IEquipmentItemBase } from './EquipmentItem';

/**
 * Electronics category
 */
export enum ElectronicsCategory {
  TARGETING = 'Targeting',
  ECM = 'ECM',
  ACTIVE_PROBE = 'Active Probe',
  C3 = 'C3 System',
  TAG = 'TAG',
  COMMUNICATIONS = 'Communications',
}

/**
 * Electronics equipment interface
 */
export interface IElectronics extends IEquipmentItemBase {
  readonly category: ElectronicsCategory;
}

// ============================================================================
// ELECTRONICS DATA - DEPRECATED
// All data now loaded from JSON files via EquipmentLookupService
// ============================================================================

/**
 * All electronics combined
 * @deprecated Use EquipmentLookupService.getAllElectronics() instead.
 */
export const ALL_ELECTRONICS: readonly IElectronics[] = [] as const;

/**
 * Get electronics by ID
 * @deprecated Use EquipmentLookupService.getById() instead.
 */
export function getElectronicsById(id: string): IElectronics | undefined {
  return ALL_ELECTRONICS.find((e) => e.id === id);
}
