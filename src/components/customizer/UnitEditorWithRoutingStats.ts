import { useMemo } from 'react';

import type { MobileLoadoutStats } from '@/components/customizer/mobile';
import type { IMechBVContext } from '@/services/construction/editableMechProjection';
import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { CockpitType } from '@/types/construction/CockpitType';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { HeatSinkType } from '@/types/construction/HeatSinkType';
import type { InternalStructureType } from '@/types/construction/InternalStructureType';
import type { IComponentTechBases } from '@/types/construction/TechBaseConfiguration';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { UnitStats } from '@/components/customizer/shared/UnitInfoBanner';
import { getSlotsShown } from '@/components/customizer/shared/unitStatStatus';
import { useStableEditableMechProjectionInput } from '@/hooks/useEditableMechProjectionInput';
import { useEquipmentCalculations } from '@/hooks/useEquipmentCalculations';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { UnitValidationState } from '@/hooks/useUnitValidation';
import { getCalculationService } from '@/services/construction/CalculationService';
import { projectEditableMech } from '@/services/construction/editableMechProjection';
import {
  getTotalAllocatedArmor,
  type IArmorAllocation,
} from '@/types/construction/ArmorAllocation';
import { LOCATION_SLOT_COUNTS } from '@/types/construction/CriticalSlotAllocation';
import { getLocationsForConfig } from '@/types/construction/MechConfigurationSystem';
import {
  TechBaseMode,
  isEffectivelyMixed,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { getMaxTotalArmor } from '@/utils/construction/armorCalculations';
import {
  calculateMaxRunMPWithModifiers,
  getMovementModifiersFromEquipment,
  type JumpJetType,
} from '@/utils/construction/movementCalculations';
import { getSlotPlacementSummary } from '@/utils/construction/slotOperations/placement';
import { logger } from '@/utils/logger';
import { roundTonnage, tonnageDifference } from '@/utils/physical/tonnage';

import { getEquipmentNeedingPlacement } from './tabs/CriticalSlotsTab.placement';

interface UnitEditorStatsInput {
  bvContext?: IMechBVContext;
  unitName: string;
  chassis: string;
  model: string;
  tonnage: number;
  configuration: MechConfiguration;
  lamType?: string;
  techBase: TechBase;
  techBaseMode: TechBaseMode;
  componentTechBases: IComponentTechBases;
  engineType: EngineType;
  engineRating: number;
  gyroType: GyroType;
  internalStructureType: InternalStructureType;
  frankenStructure?: ISerializedStructure;
  cockpitType: CockpitType;
  heatSinkType: HeatSinkType;
  heatSinkCount: number;
  armorType: ArmorTypeEnum;
  armorTonnage: number;
  armorAllocation: IArmorAllocation;
  equipment: readonly IMountedEquipmentInstance[];
  armActuators?: ArmActuatorConfig;
  jumpMP: number;
  jumpJetType: JumpJetType;
  validation: Pick<
    UnitValidationState,
    'status' | 'errorCount' | 'warningCount'
  >;
}

interface UnitEditorStatsResult {
  calculations: ReturnType<typeof useUnitCalculations>;
  equipmentWeight: number;
  unitStats: UnitStats;
  mobileLoadoutStats: MobileLoadoutStats;
  /** Items still to place, as Critical Slots lists them. */
  unplaced: readonly IMountedEquipmentInstance[];
}

export function useUnitEditorRoutingStats(
  input: UnitEditorStatsInput,
): UnitEditorStatsResult {
  const {
    unitName,
    tonnage,
    configuration,
    lamType,
    techBaseMode,
    componentTechBases,
    engineType,
    engineRating,
    gyroType,
    internalStructureType,
    frankenStructure,
    cockpitType,
    heatSinkType,
    heatSinkCount,
    armorType,
    armorTonnage,
    armorAllocation,
    equipment,
    armActuators,
    jumpMP,
    jumpJetType,
  } = input;

  const { isReady: registryReady, error: registryError } =
    useEquipmentRegistry();
  const equipmentCalcs = useEquipmentCalculations(equipment);

  const allocatedArmorPoints = useMemo(
    () => getTotalAllocatedArmor(armorAllocation, configuration),
    [armorAllocation, configuration],
  );

  const maxArmorPoints = useMemo(
    () => getMaxTotalArmor(tonnage, configuration, frankenStructure),
    [tonnage, configuration, frankenStructure],
  );

  const componentSelections = useMemo(
    () => ({
      bvContext: input.bvContext,
      equipment,
      armActuators,
      techBase: input.techBase,
      lamType,
      engineType,
      engineRating,
      gyroType,
      internalStructureType,
      frankenStructure,
      cockpitType,
      heatSinkType,
      heatSinkCount,
      armorType,
      jumpMP,
      jumpJetType,
    }),
    [
      input.bvContext,
      equipment,
      armActuators,
      input.techBase,
      lamType,
      engineType,
      engineRating,
      gyroType,
      internalStructureType,
      frankenStructure,
      cockpitType,
      heatSinkType,
      heatSinkCount,
      armorType,
      jumpMP,
      jumpJetType,
    ],
  );

  const calculations = useUnitCalculations(
    tonnage,
    componentSelections,
    armorTonnage,
    configuration,
  );

  // The BV projection input comes from the one owner (buildEditableMechProjectionInput); this hook
  // only supplies its state (the parameters, with the unit name under `name`).
  const projectionInput = useStableEditableMechProjectionInput({
    ...input,
    name: unitName,
  });
  const editableMech = useMemo(
    () => projectEditableMech(projectionInput, calculations.walkMP, 'editor'),
    [projectionInput, calculations.walkMP],
  );

  const battleValue = useMemo<number | undefined>(() => {
    if (!registryReady) return undefined;
    try {
      return getCalculationService().calculateBattleValue(editableMech);
    } catch (error) {
      logger.warn('Failed to calculate BV:', error);
      return undefined;
    }
  }, [registryReady, editableMech]);

  const heatProfile = useMemo(() => {
    if (!registryReady) return null;
    try {
      return getCalculationService().calculateHeatProfile(editableMech);
    } catch (error) {
      logger.warn('Failed to calculate heat profile:', error);
      return null;
    }
  }, [registryReady, editableMech]);

  const equipmentDataUnavailable =
    !registryReady || battleValue === undefined || heatProfile === null;
  const equipmentDataError = registryError?.message;

  const maxRunMP = useMemo(() => {
    const equipmentNames = equipment.map((item) => item.name);
    const modifiers = getMovementModifiersFromEquipment(equipmentNames);
    return calculateMaxRunMPWithModifiers(
      calculations.walkMP,
      modifiers,
      armorType,
    );
  }, [equipment, calculations.walkMP, armorType]);

  const effectiveTechBaseMode = useMemo(() => {
    if (isEffectivelyMixed(componentTechBases)) {
      return TechBaseMode.MIXED;
    }
    return techBaseMode;
  }, [techBaseMode, componentTechBases]);

  // Local contract: sum raw contributions first, then apply 0.01 t precision at
  // the stats boundary so sub-0.01 t drift never surfaces as overweight.
  // Incomplete previews retain the original raw arithmetic, including NaN.
  const rawTotalWeight =
    calculations.installedMass?.exact ??
    calculations.totalStructuralWeight + equipmentCalcs.totalWeight;
  const totalWeight = roundTonnage(rawTotalWeight);
  const weightRemaining = tonnageDifference(tonnage, rawTotalWeight);
  const totalSlots = getLocationsForConfig(configuration).reduce(
    (sum, location) => sum + LOCATION_SLOT_COUNTS[location],
    0,
  );
  const totalSlotsUsed =
    calculations.totalSystemSlots + equipmentCalcs.totalSlots;
  const slotPlacement = useMemo(
    () => getSlotPlacementSummary(equipment),
    [equipment],
  );

  const unitStats: UnitStats = useMemo(
    () => ({
      name: unitName,
      tonnage,
      techBaseMode: effectiveTechBaseMode,
      engineRating,
      walkMP: calculations.walkMP,
      runMP: calculations.runMP,
      jumpMP: calculations.totalJumpMP,
      // Named beside the total only where a partial wing makes them differ.
      ...(calculations.totalJumpMP > calculations.jumpMP && {
        jumpJets: jumpMP,
      }),
      maxRunMP,
      weightUsed: totalWeight,
      weightRemaining,
      armorPoints: allocatedArmorPoints,
      maxArmorPoints,
      criticalSlotsUsed: totalSlotsUsed,
      criticalSlotsTotal: totalSlots,
      criticalSlotsPlaced: totalSlotsUsed - slotPlacement.pendingSlots,
      criticalSlotsPending: slotPlacement.pendingSlots,
      unplacedItemCount: slotPlacement.unplacedItems,
      heatGenerated: heatProfile?.heatGenerated,
      heatDissipation:
        heatProfile?.heatDissipated ?? calculations.totalHeatDissipation,
      heatGeneration: heatProfile ?? undefined,
      battleValue,
      equipmentDataUnavailable,
      equipmentDataError,
    }),
    [
      unitName,
      tonnage,
      engineRating,
      effectiveTechBaseMode,
      calculations,
      jumpMP,
      maxRunMP,
      totalWeight,
      weightRemaining,
      allocatedArmorPoints,
      maxArmorPoints,
      totalSlotsUsed,
      totalSlots,
      slotPlacement,
      heatProfile,
      battleValue,
      equipmentDataUnavailable,
      equipmentDataError,
    ],
  );

  const unplaced = useMemo(
    () =>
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

  const mobileLoadoutStats: MobileLoadoutStats = useMemo(() => {
    return {
      weightUsed: totalWeight,
      weightMax: tonnage,
      slotsUsed: getSlotsShown({
        used: totalSlotsUsed,
        total: totalSlots,
        placed: totalSlotsUsed - slotPlacement.pendingSlots,
      }),
      slotsMax: totalSlots,
      heatGenerated: heatProfile?.heatGenerated,
      heatDissipation:
        heatProfile?.heatDissipated ?? calculations.totalHeatDissipation,
      battleValue,
      equipmentDataUnavailable,
      equipmentDataError,
      equipmentCount: equipment.length,
      unassignedCount: unplaced.length,
    };
  }, [
    equipment,
    unplaced,
    tonnage,
    totalWeight,
    totalSlotsUsed,
    totalSlots,
    slotPlacement,
    heatProfile,
    calculations.totalHeatDissipation,
    battleValue,
    equipmentDataUnavailable,
    equipmentDataError,
  ]);

  return {
    unitStats,
    mobileLoadoutStats,
    unplaced,
    calculations,
    equipmentWeight:
      calculations.installedMass?.payload ?? equipmentCalcs.totalWeight,
  };
}
