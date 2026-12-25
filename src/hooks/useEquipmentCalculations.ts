/**
 * Equipment Calculations Hook
 *
 * Computes total weight and critical slots for mounted equipment.
 * Handles variable equipment calculations through EquipmentCalculatorService.
 */

import { useMemo } from 'react';

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { countEquipmentSlots } from '@/utils/construction/slotOperations/placement';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';

// =============================================================================
// Types
// =============================================================================

/**
 * Complete equipment calculations result
 */
export interface EquipmentCalculations {
  /** Total weight of all equipment in tons */
  readonly totalWeight: number;
  /** Total critical slots used by all equipment */
  readonly totalSlots: number;
}

// =============================================================================
// Hook Implementation
// =============================================================================

/**
 * Hook for calculating equipment totals
 *
 * Provides total weight and slots for all equipment mounted on the unit.
 *
 * @param equipment - Array of mounted equipment instances
 * @returns Complete equipment calculations
 *
 * @example
 * const equipment = useUnitStore((s) => s.equipment);
 * const calculations = useEquipmentCalculations(equipment);
 * logger.debug(`Total weight: ${calculations.totalWeight}t`);
 */
export function useEquipmentCalculations(
  equipment: readonly IMountedEquipmentInstance[],
): EquipmentCalculations {
  return useMemo(
    () => ({
      totalWeight: getEquipmentPayloadWeight(equipment),
      totalSlots: countEquipmentSlots(equipment),
    }),
    [equipment],
  );
}
