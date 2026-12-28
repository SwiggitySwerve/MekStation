import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  AvailableLocation,
  LoadoutEquipmentItem,
} from '@/components/customizer/equipment/GlobalLoadoutTray';
import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import type { KeptCell } from '@/utils/construction/slotOperations';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { MechLocation } from '@/types/construction';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import {
  PlacementBlock,
  singleLocationOptions,
} from '@/utils/construction/slotOperations/placementOptions';
import { countsTowardTargetingComputer } from '@/utils/construction/targetingComputerMass';
import { getWeaponById } from '@/utils/equipment/weapons/utilities';

import { mountedTechTwin } from './equipment/mountedTechTwin';
import { getEquipmentNeedingPlacement } from './tabs/CriticalSlotsTab.placement';

interface UseUnitEditorLoadoutOptions {
  unitId: string;
  isOmni: boolean;
  configuration?: MechConfiguration;
  tonnage?: number;
  equipment: readonly IMountedEquipmentInstance[];
  engineType: EngineType;
  engineRating: number;
  gyroType: GyroType;
  cockpitType?: string;
  armActuators?: ArmActuatorConfig;
  /** Source cells the editor only reads; nothing is placed on them. */
  keptCells?: readonly KeptCell[];
  removeEquipment: (instanceId: string) => void;
  clearAllEquipment: () => void;
  clearEquipmentLocation: (instanceId: string) => void;
  updateEquipmentLocation: (
    instanceId: string,
    location: MechLocation,
    slots: readonly number[],
    splitSlots?: ICriticalSlotPart,
    spreadSlots?: readonly ICriticalSlotPart[],
  ) => void;
}

interface UseUnitEditorLoadoutResult {
  selectedEquipmentId: string | null;
  loadoutEquipment: LoadoutEquipmentItem[];
  availableLocations: AvailableLocation[];
  handleSelectEquipment: (id: string | null) => void;
  handleRemoveEquipment: (instanceId: string) => void;
  handleRemoveAllEquipment: () => void;
  handleUnassignEquipment: (instanceId: string) => void;
  handleQuickAssign: (instanceId: string, location: MechLocation) => void;
  getAvailableLocationsForEquipment: (
    equipmentInstanceId: string,
  ) => AvailableLocation[];
}

function toLoadoutEquipmentItem(
  item: IMountedEquipmentInstance,
  isAllocated: boolean,
): LoadoutEquipmentItem {
  const weapon = getWeaponById(item.equipmentId);

  return {
    instanceId: item.instanceId,
    equipmentId: item.equipmentId,
    name: item.name,
    // OmniMechs and IndustrialMechs are offered the same shared names.
    techTwin: mountedTechTwin(UnitType.BATTLEMECH, item.equipmentId, item.name),
    category: item.category,
    weight: item.weight,
    criticalSlots: item.criticalSlots,
    heat: weapon?.heat ?? item.heat,
    damage: weapon?.damage,
    ranges:
      weapon && weapon.ranges
        ? {
            minimum: weapon.ranges.minimum,
            short: weapon.ranges.short,
            medium: weapon.ranges.medium,
            long: weapon.ranges.long,
          }
        : undefined,
    isAllocated,
    location: item.location,
    otherLocations: getSlotParts(item)
      .slice(1)
      .map((part) => part.location),
    isRemovable: item.isRemovable,
    isOmniPodMounted: item.isOmniPodMounted,
    targetingComputerCompatible: countsTowardTargetingComputer(
      item.equipmentId,
      item.category,
    ),
  };
}

export function useUnitEditorLoadout({
  unitId,
  isOmni,
  configuration = MechConfiguration.BIPED,
  tonnage,
  equipment,
  engineType,
  engineRating,
  gyroType,
  cockpitType,
  armActuators,
  removeEquipment,
  clearAllEquipment,
  clearEquipmentLocation,
  updateEquipmentLocation,
  keptCells,
}: UseUnitEditorLoadoutOptions): UseUnitEditorLoadoutResult {
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setSelectedEquipmentId(null);
  }, [unitId]);

  useEffect(() => {
    if (
      selectedEquipmentId &&
      !equipment.some((item) => item.instanceId === selectedEquipmentId)
    )
      setSelectedEquipmentId(null);
  }, [equipment, selectedEquipmentId]);

  const loadoutEquipment = useMemo(() => {
    const toPlace = new Set(
      getEquipmentNeedingPlacement(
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
    return equipment.map((item) =>
      toLoadoutEquipmentItem(item, !toPlace.has(item)),
    );
  }, [
    equipment,
    configuration,
    engineType,
    engineRating,
    gyroType,
    armActuators,
    cockpitType,
    tonnage,
  ]);

  const getAvailableLocationsForEquipment = useCallback(
    (instanceId: string) => {
      const item = equipment.find(
        (candidate) => candidate.instanceId === instanceId,
      );
      if (!item) return [];
      return singleLocationOptions(item, {
        configuration,
        engineType,
        engineRating,
        gyroType,
        armActuators,
        cockpitType,
        equipment: equipment.filter(
          (candidate) => candidate.instanceId !== instanceId,
        ),
        isOmni,
        keptCells,
      }).map((option) => ({
        ...option,
        label: option.location,
        reason:
          option.reason === PlacementBlock.Restricted
            ? 'Equipment is restricted from this location.'
            : option.reason === PlacementBlock.NoSpace
              ? `Needs ${item.criticalSlots} contiguous slots; ${option.availableSlots} free.`
              : option.reason,
      }));
    },
    [
      equipment,
      engineType,
      engineRating,
      gyroType,
      configuration,
      armActuators,
      cockpitType,
      isOmni,
      keptCells,
    ],
  );

  const availableLocations = useMemo(
    () =>
      selectedEquipmentId
        ? getAvailableLocationsForEquipment(selectedEquipmentId)
        : [],
    [selectedEquipmentId, getAvailableLocationsForEquipment],
  );

  const handleQuickAssign = useCallback(
    (instanceId: string, location: MechLocation) => {
      const option = getAvailableLocationsForEquipment(instanceId).find(
        (candidate) => candidate.location === location,
      );
      if (!option?.assignment) return;
      updateEquipmentLocation(
        instanceId,
        location,
        option.assignment.slots,
        undefined,
        option.assignment.spreadSlots,
      );
      setSelectedEquipmentId(null);
    },
    [getAvailableLocationsForEquipment, updateEquipmentLocation],
  );

  return {
    selectedEquipmentId,
    loadoutEquipment,
    availableLocations,
    handleSelectEquipment: setSelectedEquipmentId,
    handleRemoveEquipment: removeEquipment,
    handleRemoveAllEquipment: clearAllEquipment,
    handleUnassignEquipment: clearEquipmentLocation,
    handleQuickAssign,
    getAvailableLocationsForEquipment,
  };
}
