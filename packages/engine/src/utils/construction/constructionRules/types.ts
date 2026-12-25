/**
 * Construction Rules Types
 *
 * Shared types and interfaces for construction validation.
 */

import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { CockpitType } from '@/types/construction/CockpitType';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { HeatSinkType } from '@/types/construction/HeatSinkType';
import type { InternalStructureType } from '@/types/construction/InternalStructureType';

import type { JumpJetType } from '../movementCalculations';
import type { IStructureWeightContext } from '../structureCalculations';

/**
 * Mech configuration for construction validation
 */
export interface MechBuildConfig extends IStructureWeightContext {
  tonnage: number;
  engineRating: number;
  engineType: EngineType;
  gyroType: GyroType;
  internalStructureType: InternalStructureType;
  armorType: ArmorTypeEnum;
  totalArmorPoints: number;
  cockpitType: CockpitType;
  heatSinkType: HeatSinkType;
  totalHeatSinks: number;
  /** Installed jet count or mechanical booster size, excluding wing and underwater MP. */
  jumpMP: number;
  jumpJetType?: JumpJetType;
  /** Where each placed jet sits; only a FrankenMek's jet weight reads it. */
  jumpJetLocations?: readonly MechLocation[];
  lamType?: string;
}

export type StructuralComponents = Omit<
  MechBuildConfig,
  'armorType' | 'totalArmorPoints'
>;

/**
 * Construction step result
 */
export interface ConstructionStepResult {
  step: number;
  name: string;
  weight: number;
  criticalSlots: number;
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Full construction result
 */
export interface ConstructionResult {
  steps: ConstructionStepResult[];
  totalWeight: number;
  remainingTonnage: number;
  totalCriticalSlots: number;
  isValid: boolean;
  errors: string[];
  warnings: string[];
}
