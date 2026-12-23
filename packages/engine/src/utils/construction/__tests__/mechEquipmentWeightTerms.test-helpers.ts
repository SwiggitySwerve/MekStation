import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

export function makeMount(
  overrides: Partial<IMountedEquipmentInstance> &
    Pick<IMountedEquipmentInstance, 'equipmentId' | 'weight'>,
): IMountedEquipmentInstance {
  return {
    instanceId: overrides.instanceId ?? `${overrides.equipmentId}-1`,
    equipmentId: overrides.equipmentId,
    name: overrides.name ?? overrides.equipmentId,
    category: overrides.category ?? EquipmentCategory.MISC_EQUIPMENT,
    weight: overrides.weight,
    criticalSlots: overrides.criticalSlots ?? 1,
    heat: overrides.heat ?? 0,
    techBase: overrides.techBase ?? TechBase.INNER_SPHERE,
    location:
      'location' in overrides ? overrides.location : MechLocation.LEFT_TORSO,
    slots: 'slots' in overrides ? overrides.slots : [0],
    isRearMounted: overrides.isRearMounted ?? false,
    isRemovable: overrides.isRemovable ?? true,
    isOmniPodMounted: overrides.isOmniPodMounted ?? false,
  };
}
