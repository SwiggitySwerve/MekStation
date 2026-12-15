import type { UnitState } from '@/stores/unitState';
import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import {
  getPlacementRule,
  getSplitEquipmentRule,
} from '@/types/equipment/EquipmentPlacement';
import {
  singleLocationOptions,
  type IEquipmentPlacementOption,
} from '@/utils/construction/slotOperations/placementOptions';
import { tonnageDifference } from '@/utils/physical/tonnage';

import {
  createCalculatedEquipment,
  recalculateTargetingComputers,
} from './unitEquipmentAddition';

export type CatalogPlacementState = Pick<
  UnitState,
  | 'equipment'
  | 'tonnage'
  | 'engineType'
  | 'gyroType'
  | 'cockpitType'
  | 'configuration'
  | 'isOmni'
  | 'armActuators'
>;

export interface ICatalogEquipmentPlacement {
  readonly equipment?: IMountedEquipmentInstance;
  readonly locations: readonly IEquipmentPlacementOption[];
  readonly weightChange: number;
  readonly error?: string;
}

export type AddEquipmentAtLocationResult =
  | { readonly success: true; readonly instanceId: string }
  | { readonly success: false; readonly error: string };

export function previewCatalogEquipmentPlacement(
  item: IEquipmentItem,
  state: CatalogPlacementState,
  readOnly = false,
): ICatalogEquipmentPlacement {
  if (readOnly)
    return { locations: [], weightChange: 0, error: 'This unit is read-only.' };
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
  const locations = singleLocationOptions(equipment, state, readOnly);
  return { equipment, locations, weightChange };
}
