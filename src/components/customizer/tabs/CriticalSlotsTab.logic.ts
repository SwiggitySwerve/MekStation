import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { ICriticalSlotIssue } from '@/types/validation/UnitValidationInterfaces';

import { useKeptSourceCells } from '@/hooks/useKeptSourceCells';
import { useCustomizerStore } from '@/stores/useCustomizerStore';
import { useUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { getUnallocatedUnhittables } from '@/utils/construction/slotOperations';

import type { LocationData } from '../critical-slots';

import { slotsToCritEntries } from '../critical-slots';
import { buildPlacementFingerprint } from './CriticalSlotsTab.auto';
import {
  runCompactAction,
  runFillAction,
  runSortAction,
  scheduleAutoFillUnhittables,
  scheduleAutoOrganizeEquipment,
} from './CriticalSlotsTab.logicAuto';
import { useCriticalSlotPlacement } from './CriticalSlotsTab.placement';
import {
  buildAssignableSlots,
  findEquipmentByInstanceId,
  handleEquipmentDropAction,
  handleEquipmentRemoveAction,
  handleSlotClickAction,
} from './CriticalSlotsTab.slotActions';
import { buildLocationSlots } from './CriticalSlotsTab.slotBuilders';

interface UseCriticalSlotsTabLogicArgs {
  readonly readOnly: boolean;
  readonly selectedEquipmentId?: string | null;
  readonly onSelectEquipment?: (id: string | null) => void;
}

interface AutoModeSettingsView {
  readonly autoFillUnhittables: boolean;
  readonly autoCompact: boolean;
  readonly autoSort: boolean;
}

interface UseCriticalSlotsTabLogicResult {
  readonly locations: readonly MechLocation[];
  readonly isBiped: boolean;
  readonly placementIssues: readonly ICriticalSlotIssue[];
  readonly isSuperheavy: boolean;
  readonly unassignedEquipment: readonly IMountedEquipmentInstance[];
  readonly isOmni: boolean;
  readonly autoModeSettings: AutoModeSettingsView;
  readonly toggleAutoFillUnhittables: () => void;
  readonly toggleAutoCompact: () => void;
  readonly toggleAutoSort: () => void;
  readonly getLocationData: (location: MechLocation) => LocationData;
  readonly getAssignableSlots: (location: MechLocation) => number[];
  readonly handleSlotClick: (location: MechLocation, slotIndex: number) => void;
  readonly handleEquipmentDrop: (
    location: MechLocation,
    slotIndex: number,
    equipmentId: string,
  ) => void;
  readonly handleEquipmentRemove: (
    location: MechLocation,
    slotIndex: number,
  ) => void;
  readonly handleReset: () => void;
  readonly handleFill: () => void;
  readonly handleCompact: () => void;
  readonly handleSort: () => void;
  readonly handleEquipmentDragStart: (equipmentId: string) => void;
}

export function useCriticalSlotsTabLogic({
  readOnly,
  selectedEquipmentId,
  onSelectEquipment,
}: UseCriticalSlotsTabLogicArgs): UseCriticalSlotsTabLogicResult {
  const configuration =
    useUnitStore((s) => s.configuration) ?? MechConfiguration.BIPED;
  const equipment = useUnitStore((s) => s.equipment);
  const engineType = useUnitStore((s) => s.engineType);
  const engineRating = useUnitStore((s) => s.engineRating);
  const gyroType = useUnitStore((s) => s.gyroType);
  const cockpitType = useUnitStore((s) => s.cockpitType);
  const armActuators = useUnitStore((s) => s.armActuators);
  const isOmni = useUnitStore((s) => s.isOmni);
  const keptCells = useKeptSourceCells();
  const tonnage = useUnitStore((s) => s.tonnage);
  const unitIsSuperheavy = tonnage > 100;
  const updateEquipmentLocation = useUnitStore(
    (s) => s.updateEquipmentLocation,
  );
  const bulkUpdateEquipmentLocations = useUnitStore(
    (s) => s.bulkUpdateEquipmentLocations,
  );
  const clearEquipmentLocation = useUnitStore((s) => s.clearEquipmentLocation);
  const resetEquipmentLocations = useUnitStore(
    (s) => s.resetEquipmentLocations,
  );

  const autoModeSettings = useCustomizerStore((s) => s.autoModeSettings);
  const toggleAutoFillUnhittables = useCustomizerStore(
    (s) => s.toggleAutoFillUnhittables,
  );
  const toggleAutoCompact = useCustomizerStore((s) => s.toggleAutoCompact);
  const toggleAutoSort = useCustomizerStore((s) => s.toggleAutoSort);

  const selectedEquipment = useMemo(
    () => findEquipmentByInstanceId(equipment, selectedEquipmentId),
    [equipment, selectedEquipmentId],
  );

  const getLocationData = useCallback(
    (location: MechLocation): LocationData => {
      const slots = buildLocationSlots(
        location,
        engineType,
        engineRating,
        gyroType,
        equipment,
        armActuators,
        cockpitType,
        configuration,
        keptCells,
      );
      return {
        location,
        slots,
        entries: slotsToCritEntries(slots, unitIsSuperheavy),
        isSuperheavy: unitIsSuperheavy,
      };
    },
    [
      equipment,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      configuration,
      keptCells,
      unitIsSuperheavy,
    ],
  );

  const getAssignableSlots = useCallback(
    (location: MechLocation): number[] =>
      buildAssignableSlots({
        selectedEquipment,
        readOnly,
        location,
        getLocationData,
        configuration,
      }),
    [selectedEquipment, readOnly, getLocationData, configuration],
  );

  const handleSlotClick = useCallback(
    (location: MechLocation, slotIndex: number) => {
      handleSlotClickAction({
        readOnly,
        selectedEquipment,
        location,
        slotIndex,
        getLocationData,
        getAssignableSlots,
        configuration,
        updateEquipmentLocation,
        onSelectEquipment,
      });
    },
    [
      readOnly,
      selectedEquipment,
      getLocationData,
      getAssignableSlots,
      configuration,
      updateEquipmentLocation,
      onSelectEquipment,
    ],
  );

  const handleEquipmentDrop = useCallback(
    (location: MechLocation, slotIndex: number, equipmentId: string) => {
      handleEquipmentDropAction({
        readOnly,
        equipment,
        location,
        slotIndex,
        equipmentId,
        getLocationData,
        configuration,
        updateEquipmentLocation,
        onSelectEquipment,
      });
    },
    [
      readOnly,
      equipment,
      getLocationData,
      configuration,
      updateEquipmentLocation,
      onSelectEquipment,
    ],
  );

  const handleEquipmentRemove = useCallback(
    (location: MechLocation, slotIndex: number) => {
      handleEquipmentRemoveAction({
        readOnly,
        location,
        slotIndex,
        getLocationData,
        clearEquipmentLocation,
      });
    },
    [readOnly, getLocationData, clearEquipmentLocation],
  );

  const handleReset = useCallback(() => {
    if (!readOnly) resetEquipmentLocations();
  }, [readOnly, resetEquipmentLocations]);

  /** What every fill, compact and sort action needs. */
  const assignment = useMemo(
    () => ({
      readOnly,
      equipment,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      configuration,
      isOmni,
      keptCells,
      bulkUpdateEquipmentLocations,
    }),
    [
      readOnly,
      equipment,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      configuration,
      isOmni,
      keptCells,
      bulkUpdateEquipmentLocations,
    ],
  );

  const handleFill = useCallback(() => runFillAction(assignment), [assignment]);

  const handleCompact = useCallback(
    () => runCompactAction(assignment),
    [assignment],
  );

  const handleSort = useCallback(() => runSortAction(assignment), [assignment]);

  const isAutoRunning = useRef(false);

  const unallocatedUnhittableCount = useMemo(() => {
    return getUnallocatedUnhittables(equipment).length;
  }, [equipment]);

  useEffect(
    () =>
      scheduleAutoFillUnhittables({
        ...assignment,
        autoModeSettings,
        isAutoRunning,
        unallocatedUnhittableCount,
      }),
    [unallocatedUnhittableCount, autoModeSettings, assignment],
  );

  const placementFingerprint = useMemo(
    () => buildPlacementFingerprint(equipment),
    [equipment],
  );

  useEffect(
    () =>
      scheduleAutoOrganizeEquipment({
        ...assignment,
        autoModeSettings,
        isAutoRunning,
      }),
    [placementFingerprint, autoModeSettings, assignment],
  );

  const handleEquipmentDragStart = useCallback(
    (equipmentId: string) => {
      onSelectEquipment?.(equipmentId);
    },
    [onSelectEquipment],
  );

  const { locations, isBiped, placementIssues, unassignedEquipment } =
    useCriticalSlotPlacement({
      equipment,
      configuration,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      tonnage,
    });

  return {
    locations,
    isBiped,
    placementIssues,
    isSuperheavy: unitIsSuperheavy,
    unassignedEquipment,
    isOmni,
    autoModeSettings,
    toggleAutoFillUnhittables,
    toggleAutoCompact,
    toggleAutoSort,
    getLocationData,
    getAssignableSlots,
    handleSlotClick,
    handleEquipmentDrop,
    handleEquipmentRemove,
    handleReset,
    handleFill,
    handleCompact,
    handleSort,
    handleEquipmentDragStart,
  };
}
