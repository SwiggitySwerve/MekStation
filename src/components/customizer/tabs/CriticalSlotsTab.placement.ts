import { useMemo } from 'react';

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { ICriticalSlotIssue } from '@/types/validation/UnitValidationInterfaces';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { MechLocation } from '@/types/construction';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import {
  MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import {
  getEquipmentSlotIssues,
  hasAssignedCriticalSlots,
} from '@/utils/construction/slotOperations/placement';

/**
 * Equipment the Critical Slots tab lists in its "to place" banner: not yet in
 * slots, or flagged by a placement issue. Every other count of unplaced items
 * in the customizer asks here too.
 */
function selectEquipmentNeedingPlacement(
  equipment: readonly IMountedEquipmentInstance[],
  placementIssues: readonly ICriticalSlotIssue[],
): readonly IMountedEquipmentInstance[] {
  return equipment.filter(
    (item) =>
      !hasAssignedCriticalSlots(item) ||
      placementIssues.some((issue) => issue.instanceId === item.instanceId),
  );
}

export function getEquipmentNeedingPlacement(
  equipment: readonly IMountedEquipmentInstance[],
  configuration: MechConfiguration,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  tonnage?: number,
): readonly IMountedEquipmentInstance[] {
  return selectEquipmentNeedingPlacement(
    equipment,
    getEquipmentSlotIssues(
      equipment,
      configuration,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      tonnage,
    ),
  );
}

interface UseCriticalSlotPlacementArgs {
  readonly equipment: readonly IMountedEquipmentInstance[];
  readonly configuration: MechConfiguration;
  readonly engineType: EngineType;
  readonly engineRating: number;
  readonly gyroType: GyroType;
  readonly armActuators?: ArmActuatorConfig;
  readonly cockpitType?: string;
  readonly tonnage: number;
}

interface UseCriticalSlotPlacementResult {
  readonly locations: readonly MechLocation[];
  readonly isBiped: boolean;
  readonly placementIssues: readonly ICriticalSlotIssue[];
  readonly unassignedEquipment: readonly IMountedEquipmentInstance[];
}

export function useCriticalSlotPlacement({
  equipment,
  configuration,
  engineType,
  engineRating,
  gyroType,
  armActuators,
  cockpitType,
  tonnage,
}: UseCriticalSlotPlacementArgs): UseCriticalSlotPlacementResult {
  const locations = useMemo(
    () => getLocationsForConfig(configuration),
    [configuration],
  );
  const placementIssues = useMemo(
    () =>
      getEquipmentSlotIssues(
        equipment,
        configuration,
        engineType,
        engineRating,
        gyroType,
        armActuators,
        cockpitType,
        tonnage,
      ),
    [
      equipment,
      configuration,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      tonnage,
    ],
  );

  const unassignedEquipment = useMemo(
    () => selectEquipmentNeedingPlacement(equipment, placementIssues),
    [equipment, placementIssues],
  );

  return {
    locations,
    isBiped: configuration === MechConfiguration.BIPED,
    placementIssues,
    unassignedEquipment,
  };
}
