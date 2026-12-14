/**
 * Weight Validation Utilities
 *
 * Pure functions for calculating structural weight for validation.
 * Normalizes string inputs for the shared construction calculation.
 *
 * @spec openspec/specs/unit-validation-framework/spec.md
 */

import type { EditorWeightSelections } from '@/utils/construction/editorMechWeight';
import type { IStructureWeightContext } from '@/utils/construction/structureCalculations';

import {
  mapEngineType,
  mapHeatSinkType,
} from '@/services/units/unitLoaderService/componentMappers';
import { getCockpitDefinition } from '@/types/construction/CockpitType';
import { CockpitType } from '@/types/construction/CockpitType';
import { GyroType } from '@/types/construction/GyroType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { calculateHeatSinkWeight } from '@/utils/construction/heatSinkCalculations';
import { calculateStructureWeight } from '@/utils/construction/structureCalculations';
import {
  assessUnitWeight,
  type IUnitOverweightContext,
} from '@/utils/validation/unitWeight';

/**
 * Parameters for structural weight calculation
 */
export interface StructuralWeightParams
  extends
    IStructureWeightContext,
    Pick<
      EditorWeightSelections,
      | 'bvContext'
      | 'equipment'
      | 'techBase'
      | 'jumpMP'
      | 'jumpJetType'
      | 'lamType'
    > {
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
}

/** Use the editor's purchased armor tonnage and installed components. */
export function calculateStructuralWeight(
  params: StructuralWeightParams,
): number {
  return getEditorMechWeight(
    params.tonnage,
    {
      ...params,
      engineType: mapEngineType(
        params.engineType,
        params.techBase ?? TechBase.INNER_SPHERE,
      ),
      gyroType: params.gyroType as GyroType,
      internalStructureType:
        params.internalStructureType as InternalStructureType,
      cockpitType: params.cockpitType as CockpitType,
      heatSinkType: mapHeatSinkType(params.heatSinkType),
    },
    params.armorTonnage,
    params.configuration,
  ).weights.totalStructuralWeight;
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
  return calculateEngineWeight(
    engineRating,
    mapEngineType(engineType, TechBase.INNER_SPHERE),
  );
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
    mapHeatSinkType(heatSinkType),
    mapEngineType(engineType, TechBase.INNER_SPHERE),
  );
}

/**
 * Calculate remaining design weight capacity in hundredths of a ton.
 *
 * @param maxWeight - Maximum unit weight (tonnage)
 * @param allocatedWeight - Currently allocated weight (raw sum)
 * @returns Remaining design weight available (can be negative if over capacity, NaN if unavailable)
 */
export function getRemainingWeight(
  maxWeight: number,
  allocatedWeight: number,
): number {
  return assessUnitWeight(allocatedWeight, maxWeight).remaining;
}

/**
 * Check if weight allocation is within limits in hundredths of a ton.
 *
 * @param maxWeight - Maximum unit weight (tonnage)
 * @param allocatedWeight - Currently allocated weight (raw sum)
 * @param context - Optional unit family context for pinned MegaMek overweight tolerance
 * @returns True if within limits, false if over capacity or unavailable
 */
export function isWithinWeightLimit(
  maxWeight: number,
  allocatedWeight: number,
  context?: IUnitOverweightContext,
): boolean {
  return !assessUnitWeight(allocatedWeight, maxWeight, context).overweight;
}

/**
 * Calculate family-specific weight overflow amount above the enforced limit.
 *
 * @param maxWeight - Maximum unit weight (tonnage)
 * @param allocatedWeight - Currently allocated weight (raw sum)
 * @param context - Optional unit family context for pinned MegaMek overweight tolerance
 * @returns Amount over enforced limit (0 if within limits, NaN if unavailable)
 */
export function getWeightOverflow(
  maxWeight: number,
  allocatedWeight: number,
  context?: IUnitOverweightContext,
): number {
  const { excess } = assessUnitWeight(allocatedWeight, maxWeight, context);
  if (!Number.isFinite(excess)) return Number.NaN;
  return Math.max(0, excess);
}
