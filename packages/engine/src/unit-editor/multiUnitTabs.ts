/**
 * Multi-Unit Tab Store Types
 *
 * Type definitions for multi-unit tab management.
 */

import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { JumpJetType } from '@/utils/construction/movementCalculations';

import {
  UNIT_TEMPLATES as MECH_TEMPLATES,
  type IMechTemplate,
} from './unitTemplates';

// =============================================================================
// Component Selections Interface
// =============================================================================

/**
 * All component selections for a unit
 */
export interface IComponentSelections {
  // Engine
  engineType: EngineType;
  engineRating: number;

  // Gyro
  gyroType: GyroType;

  // Structure
  internalStructureType: InternalStructureType;
  frankenStructure?: ISerializedStructure;

  // Cockpit
  cockpitType: CockpitType;

  // Heat Sinks
  heatSinkType: HeatSinkType;
  heatSinkCount: number;

  // Armor
  armorType: ArmorTypeEnum;

  // Jump Jets
  jumpMP?: number;
  jumpJetType?: JumpJetType;
}

// =============================================================================
// Unit Tab Interface
// =============================================================================

export interface UnitTemplate extends IMechTemplate {
  readonly jumpMP: number;
}

// This store also records the jump setting of an empty chassis.
function asMultiUnitTemplate(template: IMechTemplate): UnitTemplate {
  return { ...template, jumpMP: 0 };
}

export const UNIT_TEMPLATES: readonly UnitTemplate[] =
  MECH_TEMPLATES.map(asMultiUnitTemplate);

// =============================================================================
// Store State Interface
// =============================================================================
