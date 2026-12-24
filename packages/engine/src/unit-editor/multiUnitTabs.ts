/**
 * Multi-Unit Tab Store Types
 *
 * Type definitions for multi-unit tab management.
 */

import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { CockpitType } from '@/types/construction/CockpitType';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { HeatSinkType } from '@/types/construction/HeatSinkType';
import type { InternalStructureType } from '@/types/construction/InternalStructureType';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { JumpJetType } from '@/utils/construction/movementCalculations';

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
