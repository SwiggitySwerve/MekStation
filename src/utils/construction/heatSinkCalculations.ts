/**
 * Heat Sink Calculations
 *
 * Functions for calculating heat sink requirements and placement.
 *
 * @spec openspec/specs/heat-sink-system/spec.md
 */

import { EngineType } from '../../types/construction/EngineType';
import {
  HeatSinkType,
  getHeatSinkDefinition,
} from '../../types/construction/HeatSinkType';
import {
  calculateIntegralHeatSinks,
  getWeightFreeEngineHeatSinks,
} from './engineCalculations';

/**
 * Construction minimum: a Mek must mount at least the heat sinks its engine
 * carries weight-free (10 fusion, 5 fission, 1 fuel cell, 0 otherwise).
 *
 * @returns The error message, or null when the count meets the minimum
 */
export function heatSinkMinimumError(
  totalHeatSinks: number,
  engineType: EngineType,
): string | null {
  const minimum = getWeightFreeEngineHeatSinks(engineType);
  return totalHeatSinks < minimum
    ? `Minimum ${minimum} heat sinks required (have ${totalHeatSinks})`
    : null;
}

/**
 * Calculate total heat dissipation capacity
 *
 * @param heatSinkType - Type of heat sinks
 * @param totalCount - Total number of heat sinks
 * @returns Total heat dissipation
 */
export function calculateHeatDissipation(
  heatSinkType: HeatSinkType,
  totalCount: number,
): number {
  const definition = getHeatSinkDefinition(heatSinkType);
  if (!definition) {
    return totalCount;
  }
  return totalCount * definition.dissipation;
}

/**
 * Calculate number of external (non-integrated) heat sinks needed
 *
 * @param totalNeeded - Total heat sinks desired
 * @param engineRating - Engine rating
 * @param engineType - Engine type
 * @returns Number of external heat sinks
 */
export function calculateExternalHeatSinks(
  totalNeeded: number,
  engineRating: number,
  engineType: EngineType,
): number {
  const integrated = calculateIntegralHeatSinks(engineRating, engineType);
  return Math.max(0, totalNeeded - integrated);
}

/**
 * Calculate weight of heat sinks requiring weight
 *
 * The engine carries some heat sinks weight-free
 * (getWeightFreeEngineHeatSinks); only sinks beyond that allowance add weight,
 * each at its type's per-sink weight (compact sinks included).
 *
 * NOTE: This is different from "external" heat sinks (which refers to slots).
 * - External = heat sinks not integrated in engine (require slots)
 * - Weight-requiring = heat sinks beyond the engine's weight-free allowance
 *
 * @param totalHeatSinks - Total number of heat sinks on the mech
 * @param heatSinkType - Type of heat sinks
 * @param engineType - Engine type, which sets the weight-free allowance
 * @returns Weight in tons
 */
export function calculateHeatSinkWeight(
  totalHeatSinks: number,
  heatSinkType: HeatSinkType,
  engineType: EngineType,
): number {
  const definition = getHeatSinkDefinition(heatSinkType);
  const weightPerSink = definition?.weight ?? 1.0;
  const heatSinksRequiringWeight = Math.max(
    0,
    totalHeatSinks - getWeightFreeEngineHeatSinks(engineType),
  );
  return heatSinksRequiringWeight * weightPerSink;
}

/**
 * Calculate critical slots needed for external heat sinks
 *
 * @param externalCount - Number of external heat sinks
 * @param heatSinkType - Type of heat sinks
 * @returns Total critical slots needed
 */
export function calculateExternalHeatSinkSlots(
  externalCount: number,
  heatSinkType: HeatSinkType,
): number {
  const definition = getHeatSinkDefinition(heatSinkType);
  if (!definition) {
    return externalCount;
  }
  return externalCount * definition.criticalSlots;
}

/**
 * Validate heat sink configuration
 *
 * @param totalHeatSinks - Total number of heat sinks
 * @param heatSinkType - Type of heat sinks
 * @param engineRating - Engine rating
 * @param engineType - Engine type
 * @returns Validation result
 */
export function validateHeatSinks(
  totalHeatSinks: number,
  heatSinkType: HeatSinkType,
  engineRating: number,
  engineType: EngineType,
): { isValid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const minimumError = heatSinkMinimumError(totalHeatSinks, engineType);
  if (minimumError) {
    errors.push(minimumError);
  }

  // Check heat sink type definition exists
  const definition = getHeatSinkDefinition(heatSinkType);
  if (!definition) {
    errors.push(`Unknown heat sink type: ${heatSinkType}`);
  }

  // Check integral capacity
  const integrated = calculateIntegralHeatSinks(engineRating, engineType);
  if (totalHeatSinks > integrated) {
    const external = totalHeatSinks - integrated;
    if (external > 20) {
      warnings.push(
        `Large number of external heat sinks (${external}) may be inefficient`,
      );
    }
  }

  return { isValid: errors.length === 0, errors, warnings };
}

/**
 * Get heat sink configuration summary
 *
 * @param totalHeatSinks - Total number of heat sinks
 * @param heatSinkType - Type of heat sinks
 * @param engineRating - Engine rating
 * @param engineType - Engine type
 * @returns Configuration summary
 */
export function getHeatSinkSummary(
  totalHeatSinks: number,
  heatSinkType: HeatSinkType,
  engineRating: number,
  engineType: EngineType,
): {
  integrated: number;
  external: number;
  weight: number;
  slots: number;
  dissipation: number;
  weightFree: number;
} {
  const integrated = calculateIntegralHeatSinks(engineRating, engineType);
  const external = calculateExternalHeatSinks(
    totalHeatSinks,
    engineRating,
    engineType,
  );
  const weight = calculateHeatSinkWeight(
    totalHeatSinks,
    heatSinkType,
    engineType,
  );
  const slots = calculateExternalHeatSinkSlots(external, heatSinkType);
  const dissipation = calculateHeatDissipation(heatSinkType, totalHeatSinks);
  const weightFree = Math.min(
    totalHeatSinks,
    getWeightFreeEngineHeatSinks(engineType),
  );

  return { integrated, external, weight, slots, dissipation, weightFree };
}
