import type { MechLocation } from '@/types/construction';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';

export function mounted(
  instanceId: string,
  criticalSlots: number,
  placement?: { location: MechLocation; slots: number[] },
): IMountedEquipmentInstance {
  return {
    instanceId,
    equipmentId: instanceId,
    name: instanceId,
    category: EquipmentCategory.ENERGY_WEAPON,
    weight: 1,
    criticalSlots,
    heat: 0,
    techBase: TechBase.INNER_SPHERE,
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
    ...placement,
  };
}

export const issuesFor = (item: IMountedEquipmentInstance) =>
  getEquipmentSlotIssues(
    [item],
    MechConfiguration.BIPED,
    EngineType.STANDARD,
    250,
    GyroType.STANDARD,
  );
