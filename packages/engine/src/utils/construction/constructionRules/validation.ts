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

  // Step 1: Tonnage
  steps.push(validateTonnage(config.tonnage));

  // Step 2: Internal Structure
  steps.push(
    calculateInternalStructure(
      config.tonnage,
      config.internalStructureType,
      config,
    ),
  );

  // Step 3: Engine
  steps.push(
    calculateEngine(
      config.tonnage,
      config.engineRating,
      config.engineType,
      config.cockpitType,
    ),
  );

  // Step 4: Gyro
  steps.push(calculateGyro(config.engineRating, config.gyroType));

  // Step 5: Cockpit
  steps.push(calculateCockpit(config.cockpitType));

  // Step 6: Heat Sinks
  steps.push(
    calculateHeatSinks(
      config.heatSinkType,
      config.totalHeatSinks,
      config.engineRating,
      config.engineType,
    ),
  );

  // Step 7: Armor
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

  // Aggregate results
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

  // Check total weight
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
