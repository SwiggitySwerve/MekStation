import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { MechLocation, LOCATION_SLOT_COUNTS } from '@/types/construction';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import {
  getFixedSlotNames,
  type ArmActuatorConfig,
} from '@/utils/construction/slotOperations/topology';

import type { SlotContent } from '../critical-slots';

export function buildLocationSlots(
  location: MechLocation,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  equipment: readonly IMountedEquipmentInstance[],
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  configuration?: MechConfiguration,
): SlotContent[] {
  const fixed = getFixedSlotNames(
    location,
    engineType,
    engineRating,
    gyroType,
    armActuators,
    cockpitType,
    configuration,
  );
  const filled = new Map<number, SlotContent>();
  for (const item of equipment) {
    const here = getSlotParts(item)
      .filter((part) => part.location === location)
      .flatMap((part) => part.slots);
    here.forEach((index, offset) => {
      const slot: SlotContent = {
        index,
        type: 'equipment',
        name: item.name,
        equipmentId: item.instanceId,
        isFirstSlot: offset === 0,
        isLastSlot: offset === here.length - 1,
        totalSlots:
          item.splitSlots || item.spreadSlots
            ? here.length
            : item.criticalSlots,
        isOmniPodMounted: item.isOmniPodMounted,
      };
      // A superheavy slot can hold a second ammunition bin.
      const first = filled.get(index);
      filled.set(index, first ? { ...first, secondary: slot } : slot);
    });
  }
  return Array.from(
    { length: LOCATION_SLOT_COUNTS[location] || 6 },
    (_, index) => {
      const name = fixed.get(index);
      return name
        ? { index, type: 'system', name }
        : (filled.get(index) ?? { index, type: 'empty' });
    },
  );
}
