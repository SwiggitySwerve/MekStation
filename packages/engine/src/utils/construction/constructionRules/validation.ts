/**
 * Construction Validation
 *
 * Full construction validation orchestration.
 */

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { formatTonnage } from '@/utils/physical/tonnage';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import type {
  ConstructionResult,
  ConstructionStepResult,
  MechBuildConfig,
} from './types';

import {
  calculateCockpit,
  calculateEngine,
  calculateGyro,
  calculateHeatSinks,
  calculateInternalStructure,
} from './components';
import {
  calculateArmor,
  calculateMovementEquipment,
  validateTonnage,
} from './tonnage';

/**
 * Run full construction validation
 */
export function validateConstruction(
  config: MechBuildConfig,
): ConstructionResult {
  const steps: ConstructionStepResult[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  steps.push(validateTonnage(config.tonnage));

  steps.push(
    calculateInternalStructure(
      config.tonnage,
      config.internalStructureType,
      config,
    ),
  );

  steps.push(
    calculateEngine(
      config.tonnage,
      config.engineRating,
      config.engineType,
      config.cockpitType,
    ),
  );

  steps.push(calculateGyro(config.engineRating, config.gyroType));

  steps.push(calculateCockpit(config.cockpitType));

  steps.push(
    calculateHeatSinks(
      config.heatSinkType,
      config.totalHeatSinks,
      config.engineRating,
      config.engineType,
    ),
  );

  steps.push(
    calculateArmor(config.armorType, config.totalArmorPoints, config.tonnage),
  );

  const movement = calculateMovementEquipment(config);
  if (
    !Number.isFinite(movement.weight) ||
    movement.weight !== 0 ||
    !movement.isValid
  ) {
    steps.push(movement);
  }

  let rawTotalWeight = 0;
  let totalCriticalSlots = 0;

  for (const step of steps) {
    rawTotalWeight += step.weight;
    totalCriticalSlots += step.criticalSlots;
    errors.push(...step.errors);
    warnings.push(...step.warnings);
  }

  const weight = assessUnitWeight(rawTotalWeight, config.tonnage, {
    unitType: UnitType.BATTLEMECH,
  });

  if (weight.overweight) {
    if (Number.isFinite(weight.allocated) && Number.isFinite(weight.design)) {
      errors.push(
        `Total weight (${formatTonnage(rawTotalWeight)}t) exceeds tonnage (${formatTonnage(config.tonnage)}t)`,
      );
    } else {
      errors.push(
        `Total weight is unavailable (${formatTonnage(rawTotalWeight)}t vs ${formatTonnage(config.tonnage)}t)`,
      );
    }
  }

  return {
    steps,
    totalWeight: weight.allocated,
    remainingTonnage: weight.remaining,
    totalCriticalSlots,
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}
