/**
 * Equipment Calculations Hook
 *
 * Computes total weight and critical slots for mounted equipment.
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
