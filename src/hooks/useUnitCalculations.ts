import { useMemo } from 'react';

import type { IComponentSelections } from '@/unit-editor/multiUnitTabs';
import type { MechWeightBreakdown } from '@/utils/construction/constructionRules/tonnage';
import type { EditorWeightSelections } from '@/utils/construction/editorMechWeight';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { getCockpitDefinition } from '@/types/construction/CockpitType';
import { getEngineSideTorsoSlots } from '@/types/construction/EngineType';
import { getInternalStructureDefinition } from '@/types/construction/InternalStructureType';
import {
  MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import { getArmorCriticalSlots } from '@/utils/construction/armorCalculations';
import { getEditorMechWeightBreakdown } from '@/utils/construction/editorMechWeight';
import {
  calculateRatedWalkMP,
  getEngineCTSlots,
} from '@/utils/construction/engineCalculations';
import {
  jetsBesideTotal,
  mechJumpMP,
  totalJumpMP,
} from '@/utils/construction/frankenJump';
import { getGyroCriticalSlots } from '@/utils/construction/gyroCalculations';
import {
  measureMechInstalledMass,
  type IMechInstalledMass,
} from '@/utils/construction/mechEquipmentWeightTerms';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { getFixedSlotIndices } from '@/utils/construction/slotOperations';

// =============================================================================
// Types
// =============================================================================

export interface UnitCalculations extends MechWeightBreakdown {
  /** Omitted for structural previews without a complete inventory. */
  readonly installedMass?: IMechInstalledMass;
  // Critical Slots
  engineSlots: number;
  gyroSlots: number;
  structureSlots: number;
  cockpitSlots: number;
  heatSinkSlots: number;
  armorSlots: number;
  jumpJetSlots: number;
  totalSystemSlots: number;

  // Heat
  integralHeatSinks: number;
  externalHeatSinks: number;
  freeHeatSinks: number;
  heatSinksRequiringWeight: number;
  totalHeatDissipation: number;

  // Movement
  walkMP: number;
  runMP: number;
  jumpMP: number;
  /** `jumpMP` with a partial wing's on top. */
  totalJumpMP: number;
  /** The jets to name beside the total (`jetsBesideTotal`). */
  jetsBesideTotal?: number;
}

// =============================================================================
// Hook Implementation
// =============================================================================

/**
 * Hook for calculating unit weights and critical slots
 *
 * @param tonnage - Unit tonnage
 * @param selections - Current component selections
 * @param armorTonnage - Armor tonnage set by user (weight is based on this, not allocated points)
 */
export function useUnitCalculations(
  tonnage: number,
  selections: IComponentSelections &
    EditorWeightSelections & { readonly armActuators?: ArmActuatorConfig },
  armorTonnage: number = 0,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): UnitCalculations {
  return useMemo(() => {
    // Get component definitions
    const structureDef = getInternalStructureDefinition(
      selections.internalStructureType,
    );
    const cockpitDef = getCockpitDefinition(selections.cockpitType);

    // =========================================================================
    // Weight Calculations
    // =========================================================================

    const breakdown = getEditorMechWeightBreakdown(
      tonnage,
      selections,
      armorTonnage,
      configuration,
    );
    const { weights, heatSinkSummary, jumpJetSlots } = breakdown;
    const installedMass =
      !selections.techBase || selections.equipment === undefined
        ? undefined
        : measureMechInstalledMass(breakdown, selections.equipment);
    const jumping = {
      ...selections,
      tonnage,
      equipment: selections.equipment ?? [],
    };
    const jumpMP = mechJumpMP(jumping);
    const integralHeatSinks = heatSinkSummary.integrated;
    const externalHeatSinks = heatSinkSummary.external;
    const freeHeatSinks = heatSinkSummary.weightFree;
    const heatSinksRequiringWeight = selections.heatSinkCount - freeHeatSinks;

    // =========================================================================
    // Critical Slot Calculations
    // =========================================================================

    // Engine slots (CT + side torsos)
    const ctSlots = getEngineCTSlots(
      selections.engineRating,
      selections.engineType,
    );
    const sideSlots =
      getEngineSideTorsoSlots(selections.engineType, tonnage > 100) * 2;
    const engineSlots = ctSlots + sideSlots;

    // Gyro slots
    const gyroSlots = getGyroCriticalSlots(selections.gyroType);

    // Structure slots (Endo Steel requires slots)
    const structureSlots = structureDef?.criticalSlots ?? 0;

    // Cockpit slots
    const cockpitSlots = cockpitDef
      ? cockpitDef.headSlots + cockpitDef.otherSlots
      : 5;

    // Heat sink slots (only external heat sinks need slots)
    const heatSinkSlots = heatSinkSummary.slots;

    // Armor slots (Ferro-Fibrous requires slots)
    const armorSlots = getArmorCriticalSlots(selections.armorType);

    // Fixed system components only (engine, gyro, cockpit and the actuators
    // each limb still has): structure, armor, jump jet and heat sink slots are
    // counted from the equipment array in equipmentCalcs.totalSlots.
    const totalSystemSlots = getLocationsForConfig(configuration).reduce(
      (sum, location) =>
        sum +
        getFixedSlotIndices(
          location,
          selections.engineType,
          selections.engineRating,
          selections.gyroType,
          selections.armActuators,
          selections.cockpitType,
          configuration,
        ).size,
      0,
    );

    const totalHeatDissipation = heatSinkSummary.dissipation;

    // =========================================================================
    // Movement Calculations
    // =========================================================================

    const walkMP = calculateRatedWalkMP(
      selections.engineRating,
      tonnage,
      selections.cockpitType,
    );
    const runMP = calculateRunMP(walkMP, selections.armorType);

    return {
      ...weights,
      ...(installedMass !== undefined ? { installedMass } : {}),

      // Critical Slots
      engineSlots,
      gyroSlots,
      structureSlots,
      cockpitSlots,
      heatSinkSlots,
      armorSlots,
      jumpJetSlots,
      totalSystemSlots,

      // Heat
      integralHeatSinks,
      externalHeatSinks,
      freeHeatSinks,
      heatSinksRequiringWeight,
      totalHeatDissipation,

      // Movement
      walkMP,
      runMP,
      jumpMP,
      totalJumpMP: totalJumpMP(jumping),
      jetsBesideTotal: jetsBesideTotal(jumping),
    };
  }, [tonnage, selections, armorTonnage, configuration]);
}
