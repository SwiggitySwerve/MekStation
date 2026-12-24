import type { MechLocation } from '@/types/construction';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import {
  type MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import { isValidLocationForEquipment } from '@/types/equipment/EquipmentPlacement';
import { canChangeEquipmentMount } from '@/utils/construction/equipmentMutationPolicy';

import type { ArmActuatorConfig } from './topology';
import type { SlotAssignment } from './types';

import { getAvailableSlotIndices } from './queries';
import { findEquipmentSlotAssignment } from './splitAllocation';

export enum PlacementBlock {
  ReadOnly = 'Read-only unit',
  Fixed = 'Fixed OmniMech equipment',
  Restricted = 'Restricted location',
  NoSpace = 'No contiguous space',
}

export interface IEquipmentPlacementOption {
  readonly location: MechLocation;
  readonly start?: number;
  readonly availableSlots: number;
  readonly canFit: boolean;
  readonly reason?: PlacementBlock;
  readonly assignment?: SlotAssignment;
}

/** Shared by Critical Slots and the catalog's placement preview/confirmation. */
export function getEquipmentPlacementOption(
  equipment: IMountedEquipmentInstance,
  location: MechLocation,
  freeSlots: readonly number[],
  isOmni: boolean,
  readOnly: boolean,
  freeByLocation: ReadonlyMap<MechLocation, readonly number[]> = new Map([
    [location, freeSlots],
  ]),
  configuration?: MechConfiguration,
): IEquipmentPlacementOption {
  const assignment = findEquipmentSlotAssignment(
    equipment,
    location,
    freeByLocation,
    configuration,
  );
  const start = assignment?.slots[0];
  const reason = readOnly
    ? PlacementBlock.ReadOnly
    : !canChangeEquipmentMount(isOmni, equipment)
      ? PlacementBlock.Fixed
      : !isValidLocationForEquipment(equipment.equipmentId, location)
        ? PlacementBlock.Restricted
        : !assignment
          ? PlacementBlock.NoSpace
          : undefined;
  return {
    location,
    start,
    availableSlots: freeSlots.length,
    canFit: !reason,
    reason,
    assignment: reason ? undefined : assignment,
  };
}

export interface ISingleLocationLayout {
  readonly configuration: MechConfiguration;
  readonly engineType: EngineType;
  readonly engineRating: number;
  readonly gyroType: GyroType;
  readonly equipment: readonly IMountedEquipmentInstance[];
  readonly armActuators?: ArmActuatorConfig;
  readonly cockpitType?: string;
  readonly isOmni: boolean;
}

/** The catalog and quick assignment offer one location at a time.
 * For moves the caller supplies the other mounts, leaving the item's own slots free.
 */
export function singleLocationOptions(
  item: IMountedEquipmentInstance,
  layout: ISingleLocationLayout,
  readOnly = false,
): IEquipmentPlacementOption[] {
  return getLocationsForConfig(layout.configuration).map((location) =>
    getEquipmentPlacementOption(
      item,
      location,
      getAvailableSlotIndices(
        location,
        layout.engineType,
        layout.engineRating,
        layout.gyroType,
        layout.equipment,
        layout.armActuators,
        layout.cockpitType,
        layout.configuration,
      ),
      layout.isOmni,
      readOnly,
    ),
  );
}
