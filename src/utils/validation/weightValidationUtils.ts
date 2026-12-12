/**
 * Weight Validation Utilities
 *
 * Pure functions for calculating structural weight for validation.
 * Extracts weight calculation logic from useUnitValidation hook.
 *
 * @spec openspec/specs/unit-validation-framework/spec.md
 */

import type { IStructureWeightContext } from '@/utils/construction/structureCalculations';

import { getCockpitDefinition } from '@/types/construction/CockpitType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { getMechConversionWeight } from '@/types/construction/lamConfig';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { calculateHeatSinkWeight } from '@/utils/construction/heatSinkCalculations';
import { calculateStructureWeight } from '@/utils/construction/structureCalculations';

/**
 * Parameters for structural weight calculation
 */
export interface StructuralWeightParams extends IStructureWeightContext {
  /** Unit tonnage */
  tonnage: number;
  /** Engine type string */
  engineType: string;
  /** Engine rating */
  engineRating: number;
  /** Gyro type string */
  gyroType: string;
  /** Internal structure type string */
  internalStructureType: string;
  /** Cockpit type string */
  cockpitType: string;
  /** Heat sink type string */
  heatSinkType: string;
  /** Number of heat sinks */
  heatSinkCount: number;
  /** Armor tonnage */
  armorTonnage: number;
  lamType?: string;
}

/**
 * Calculate total structural weight for the unit
 *
 * This includes:
 * - Engine weight
 * - Gyro weight
 * - Internal structure weight
 * - Cockpit weight
 * - Heat sink weight (beyond the engine's weight-free sinks)
 * - Armor weight
 *
 * @param params - Structural weight calculation parameters
 * @returns Total structural weight in tons
 */
export function calculateStructuralWeight(
  params: StructuralWeightParams,
): number {
  const {
    tonnage,
    engineType,
    engineRating,
    gyroType,
    internalStructureType,
    cockpitType,
    heatSinkType,
    heatSinkCount,
    armorTonnage,
  } = params;

  // Engine weight
  const engineWeight = calculateEngineWeight(
    engineRating,
    engineType as EngineType,
  );

  // Gyro weight
  const gyroWeight = calculateGyroWeight(engineRating, gyroType as GyroType);

  // Structure weight
  const structureWeight = calculateStructureWeight(
    tonnage,
    internalStructureType as InternalStructureType,
    params,
  );

  // Cockpit weight
  const cockpitDef = getCockpitDefinition(cockpitType as CockpitType);
  const cockpitWeight = cockpitDef?.weight ?? 3;

  const heatSinkWeight = calculateHeatSinkWeight(
    heatSinkCount,
    heatSinkType as HeatSinkType,
    engineType as EngineType,
  );

  // Armor weight
  const armorWeight = armorTonnage;

  return (
    engineWeight +
    gyroWeight +
    structureWeight +
    cockpitWeight +
    heatSinkWeight +
    armorWeight +
    getMechConversionWeight(tonnage, params.configuration, params.lamType)
  );
}

/**
 * Calculate engine weight
 *
 * @param engineRating - Engine rating
 * @param engineType - Engine type string
 * @returns Engine weight in tons
 */
export function getEngineWeight(
  engineRating: number,
  engineType: string,
): number {
  return calculateEngineWeight(engineRating, engineType as EngineType);
}

/**
 * Calculate gyro weight
 *
 * @param engineRating - Engine rating
 * @param gyroType - Gyro type string
 * @returns Gyro weight in tons
 */
export function getGyroWeight(engineRating: number, gyroType: string): number {
  return calculateGyroWeight(engineRating, gyroType as GyroType);
}

/**
 * Calculate internal structure weight
 *
 * @param tonnage - Unit tonnage
 * @param internalStructureType - Internal structure type string
 * @returns Structure weight in tons
 */
export function getStructureWeight(
  tonnage: number,
  internalStructureType: string,
  context?: IStructureWeightContext,
): number {
  return calculateStructureWeight(
    tonnage,
    internalStructureType as InternalStructureType,
    context,
  );
}

/**
 * Calculate cockpit weight
 *
 * @param cockpitType - Cockpit type string
 * @returns Cockpit weight in tons
 */
export function getCockpitWeight(cockpitType: string): number {
  const cockpitDef = getCockpitDefinition(cockpitType as CockpitType);
  return cockpitDef?.weight ?? 3;
}

/**
 * Calculate heat sink weight (excluding the engine's weight-free heat sinks)
 *
 * @param heatSinkCount - Total number of heat sinks
 * @param heatSinkType - Heat sink type string
 * @param engineType - Engine type string
 * @returns Heat sink weight in tons
 */
export function getHeatSinkWeight(
  heatSinkCount: number,
  heatSinkType: string,
  engineType: string,
): number {
  return calculateHeatSinkWeight(
    heatSinkCount,
    heatSinkType as HeatSinkType,
    engineType as EngineType,
  );
}

/**
 * Calculate remaining weight capacity
 *
 * @param maxWeight - Maximum unit weight (tonnage)
 * @param allocatedWeight - Currently allocated weight
 * @returns Remaining weight available (can be negative if over capacity)
 */
export function getRemainingWeight(
  maxWeight: number,
  allocatedWeight: number,
): number {
  return maxWeight - allocatedWeight;
}

/**
 * Check if weight allocation is within limits
 *
 * @param maxWeight - Maximum unit weight (tonnage)
 * @param allocatedWeight - Currently allocated weight
 * @returns True if within limits, false if over capacity
 */
export function isWithinWeightLimit(
  maxWeight: number,
  allocatedWeight: number,
): boolean {
  return allocatedWeight <= maxWeight;
}

/**
 * Calculate weight overflow amount
 *
 * @param maxWeight - Maximum unit weight (tonnage)
 * @param allocatedWeight - Currently allocated weight
 * @returns Amount over capacity (0 if within limits)
 */
export function getWeightOverflow(
  maxWeight: number,
  allocatedWeight: number,
): number {
  return Math.max(0, allocatedWeight - maxWeight);
}
