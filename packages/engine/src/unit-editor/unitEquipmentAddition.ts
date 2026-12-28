import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
import type { UnitState } from '@/unit-editor/unitState';

import {
  getEquipmentCalculatorService,
  VARIABLE_EQUIPMENT,
} from '@/services/equipment/EquipmentCalculatorService';
import {
  createMountedEquipment,
  type IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { fitSpreadItem } from '@/utils/construction/slotOperations/spreadAllocation';
import { targetingComputerBasis } from '@/utils/construction/targetingComputerMass';
import { sizeByUnitTonnage } from '@/utils/construction/unitTonnageMount';
import { TARGETING_COMPUTER_IDS } from '@/utils/equipment/equipmentConstants';
import { calculateTargetingComputerSize } from '@/utils/equipment/targetingComputerUtils';

type CalculationContext = Pick<UnitState, 'tonnage' | 'equipment'> &
  Partial<Pick<UnitState, 'configuration' | 'engineType' | 'engineRating'>>;

/** The item at the weight and slot count that this unit gives it. */
export function createCalculatedEquipment(
  item: IEquipmentItem,
  instanceId: string,
  state: CalculationContext,
): IMountedEquipmentInstance {
  return fitSpreadItem(
    sizeForUnit(item, instanceId, state),
    state.configuration ?? MechConfiguration.BIPED,
  );
}

function sizeForUnit(
  item: IEquipmentItem,
  instanceId: string,
  state: CalculationContext,
): IMountedEquipmentInstance {
  const mounted = createMountedEquipment(item, instanceId);
  if (!item.variableEquipmentId)
    return sizeByUnitTonnage(mounted, state.tonnage);
  if (
    item.variableEquipmentId === VARIABLE_EQUIPMENT.TARGETING_COMPUTER_IS ||
    item.variableEquipmentId === VARIABLE_EQUIPMENT.TARGETING_COMPUTER_CLAN
  ) {
    const tonnage = targetingComputerBasis(state.equipment);
    return {
      ...mounted,
      ...calculateTargetingComputerSize(tonnage, item.techBase),
    };
  }
  const properties = getEquipmentCalculatorService().calculateProperties(
    item.variableEquipmentId,
    {
      tonnage: state.tonnage,
      techBase: item.techBase,
      // The Supercharger is sized from the engine.
      engineWeight:
        state.engineType === undefined || state.engineRating === undefined
          ? undefined
          : calculateEngineWeight(state.engineRating, state.engineType),
      isQuad:
        state.configuration === MechConfiguration.QUAD ||
        state.configuration === MechConfiguration.QUADVEE,
    },
  );
  return {
    ...mounted,
    weight: properties.weight,
    criticalSlots: properties.criticalSlots,
  };
}

export function recalculateTargetingComputers(
  equipment: IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  if (
    !equipment.some((item) => TARGETING_COMPUTER_IDS.includes(item.equipmentId))
  ) {
    return equipment;
  }
  const directFireTonnage = targetingComputerBasis(equipment);
  return equipment.map((item) =>
    TARGETING_COMPUTER_IDS.includes(item.equipmentId)
      ? {
          ...item,
          ...calculateTargetingComputerSize(directFireTonnage, item.techBase),
        }
      : item,
  );
}
