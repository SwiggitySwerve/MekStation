import type { IEditableMech } from '@/services/construction/MechBuilderService';
import type { IUnitConfig } from '@/services/printing/recordsheet/types';

import { getCalculationService } from '@/services/construction/CalculationService';
import { calculateRatedWalkMP } from '@/utils/construction/engineCalculations';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { logger } from '@/utils/logger';

import {
  buildCriticalSlotsFromEquipment,
  buildEditableArmorAllocation,
  buildEditableMech,
  buildPreviewUnitConfig,
  buildPreviewMechNameParts,
  type PreviewUnitState,
} from '../tabs/PreviewTab.builders';

export {
  buildCriticalSlotsFromEquipment,
  buildEditableArmorAllocation,
  buildEditableMech,
  buildPreviewUnitConfig,
  buildPreviewMechNameParts,
};
export type { PreviewUnitState };

export interface BattleMechPreviewProjection {
  readonly editableMech: IEditableMech;
  readonly unitConfig: IUnitConfig;
  readonly walkMP: number;
  readonly runMP: number;
  readonly battleValue: number | undefined;
  readonly cost: number | undefined;
}

export function getMovementProfile(
  engineRating: number,
  tonnage: number,
  cockpitType = '',
): { walkMP: number; runMP: number } {
  const walkMP =
    engineRating > 0 && tonnage > 0
      ? calculateRatedWalkMP(engineRating, tonnage, cockpitType)
      : 0;
  return {
    walkMP,
    runMP: calculateRunMP(walkMP),
  };
}

/** A failed calculation is unavailable (undefined), never a silent 0. */
function tryCalculate(
  label: string,
  calculate: () => number,
): number | undefined {
  try {
    return calculate();
  } catch (error) {
    logger.warn(`Failed to calculate ${label}:`, error);
    return undefined;
  }
}

function calculateBattleValueAndCost(editableMech: IEditableMech): {
  battleValue: number | undefined;
  cost: number | undefined;
} {
  const calculationService = getCalculationService();
  // Separate, so a cost failure (registry not ready) does not also drop the BV.
  return {
    battleValue: tryCalculate('BV', () =>
      calculationService.calculateBattleValue(editableMech),
    ),
    cost: tryCalculate('cost', () =>
      calculationService.calculateCost(editableMech),
    ),
  };
}

/**
 * Project the current BattleMech editor state once for every record-sheet
 * consumer. Canvas rendering, PDF export, and printing must all use the
 * returned unitConfig so their armor, critical slots, BV, and cost cannot drift.
 */
export function buildBattleMechPreviewProjection(
  state: PreviewUnitState,
  equipmentDefinitionsReady = true,
): BattleMechPreviewProjection {
  // Readiness is an explicit projection input because the singleton calculation
  // service's equipment-definition results change when its registry hydrates.
  // Before readiness (or after a load failure), leave BV and cost undefined
  // rather than projecting a misleading 0.
  const { walkMP, runMP } = getMovementProfile(
    state.engineRating,
    state.tonnage,
    state.cockpitType,
  );
  const editableMech = buildEditableMech(state, walkMP);
  const { battleValue, cost } = equipmentDefinitionsReady
    ? calculateBattleValueAndCost(editableMech)
    : { battleValue: undefined, cost: undefined };
  const unitConfig = buildPreviewUnitConfig(
    state,
    walkMP,
    runMP,
    battleValue,
    cost,
  );

  return {
    editableMech,
    unitConfig,
    walkMP,
    runMP,
    battleValue,
    cost,
  };
}
