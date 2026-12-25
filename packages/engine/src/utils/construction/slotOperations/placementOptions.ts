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
import { spreadPlan } from './spreadAllocation';

export enum PlacementBlock {
  ReadOnly = 'Read-only unit',
  Fixed = 'Fixed OmniMech equipment',
  Restricted = 'Restricted location',
  NoSpace = 'No contiguous space',
  SpreadNoSpace = 'One of the locations it fills has no free slot',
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
  const plan =
    configuration && spreadPlan(equipment.equipmentId, configuration);
  const reason = readOnly
    ? PlacementBlock.ReadOnly
    : !canChangeEquipmentMount(isOmni, equipment)
      ? PlacementBlock.Fixed
      : !isValidLocationForEquipment(equipment.equipmentId, location) ||
          plan?.locations.includes(location) === false
        ? PlacementBlock.Restricted
        : !assignment
          ? plan
            ? PlacementBlock.SpreadNoSpace
            : PlacementBlock.NoSpace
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

/** The catalog and quick assignment offer one location at a time. An item that
 * fills several locations needs room in all of them, whichever one is chosen.
 * For moves the caller supplies the other mounts, leaving the item's own slots free.
 */
export function singleLocationOptions(
  item: IMountedEquipmentInstance,
  layout: ISingleLocationLayout,
  readOnly = false,
): IEquipmentPlacementOption[] {
  const locations = getLocationsForConfig(layout.configuration);
  const spreads =
    spreadPlan(item.equipmentId, layout.configuration) !== undefined;
  const freeByLocation = new Map(
    locations.map((location) => [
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
    ]),
  );
  return locations.map((location) =>
    getEquipmentPlacementOption(
      item,
      location,
      freeByLocation.get(location) ?? [],
      layout.isOmni,
      readOnly,
      spreads ? freeByLocation : undefined,
      spreads ? layout.configuration : undefined,
    ),
  );
}
