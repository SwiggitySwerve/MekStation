import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import {
  HEAT_SINK_EQUIPMENT_IDS,
  JUMP_JET_EQUIPMENT_IDS,
} from './equipmentConstants';
import { isFrameSlotId } from './frameSlots';

/**
 * Returns true when the mounted record represents a component whose weight is
 * already included by `useUnitCalculations`.
 *
 * These records remain in the equipment array with their physical weights so
 * placement and serialization stay truthful. Aggregate unit weight must not
 * charge them again as payload equipment.
 */
export function isComponentWeightManagedEquipment(
  item: Pick<IMountedEquipmentInstance, 'equipmentId' | 'isRemovable'>,
): boolean {
  if (item.isRemovable) return false;

  return (
    HEAT_SINK_EQUIPMENT_IDS.includes(item.equipmentId) ||
    JUMP_JET_EQUIPMENT_IDS.includes(item.equipmentId) ||
    isFrameSlotId(item.equipmentId)
  );
}

export function getEquipmentPayloadWeight(
  equipment: readonly IMountedEquipmentInstance[],
): number {
  return equipment.reduce(
    (total, item) =>
      total + (isComponentWeightManagedEquipment(item) ? 0 : item.weight),
    0,
  );
}
