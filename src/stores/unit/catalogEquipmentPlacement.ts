import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import {
  getPlacementRule,
  getSplitEquipmentRule,
} from '@/types/equipment/EquipmentPlacement';
import {
  createCalculatedEquipment,
  recalculateTargetingComputers,
} from '@/unit-editor/unitEquipmentAddition';
import { mayAddToFrame } from '@/utils/construction/industrialEquipment';
import {
  singleLocationOptions,
  type IEquipmentPlacementOption,
} from '@/utils/construction/slotOperations/placementOptions';
import { tonnageDifference } from '@/utils/physical/tonnage';

export type CatalogPlacementState = Pick<
  UnitState,
  | 'equipment'
  | 'tonnage'
  | 'engineType'
  | 'engineRating'
  | 'gyroType'
  | 'cockpitType'
  | 'configuration'
  | 'isOmni'
  | 'armActuators'
  | 'armorType'
  | 'internalStructureType'
  | 'frankenStructure'
  | 'bvContext'
>;

export interface ICatalogEquipmentPlacement {
  readonly equipment?: IMountedEquipmentInstance;
  readonly locations: readonly IEquipmentPlacementOption[];
  readonly weightChange: number;
  readonly error?: string;
}

export function previewCatalogEquipmentPlacement(
  item: IEquipmentItem,
  state: CatalogPlacementState,
  readOnly = false,
): ICatalogEquipmentPlacement {
  if (readOnly)
    return { locations: [], weightChange: 0, error: 'This unit is read-only.' };
  if (!mayAddToFrame(item.id, state.internalStructureType))
    return {
      locations: [],
      weightChange: 0,
      error: 'Only an IndustrialMech can mount this equipment.',
    };
  let equipment: IMountedEquipmentInstance;
  try {
    equipment = createCalculatedEquipment(
      item,
      'catalog-placement-preview',
      state,
    );
  } catch {
    return {
      locations: [],
      weightChange: 0,
      error: 'Weight and critical slots could not be calculated for this unit.',
    };
  }
  const nextEquipment = recalculateTargetingComputers([
    ...state.equipment,
    equipment,
  ]);
  const weightChange = tonnageDifference(
    nextEquipment.reduce((sum, mounted) => sum + mounted.weight, 0),
    state.equipment.reduce((sum, mounted) => sum + mounted.weight, 0),
  );
  if (getSplitEquipmentRule(item.id) || getPlacementRule(item.id)?.canSplit) {
    return {
      equipment,
      locations: [],
      weightChange,
      error:
        'This equipment uses split allocation. Add it unassigned, then allocate it in Critical Slots.',
    };
  }
  const locations = singleLocationOptions(
    equipment,
    { ...state, keptCells: keptSourceCells(state) },
    readOnly,
  );
  return { equipment, locations, weightChange };
}
