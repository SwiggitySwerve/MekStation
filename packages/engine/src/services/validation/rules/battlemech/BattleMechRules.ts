/**
 * BattleMech-Specific Validation Rules
 *
 * Rules that apply ONLY to BattleMech and OmniMech unit types.
 * These extend/override the generic Mech category rules with
 * BattleMech-specific constraints from the TechManual.
 *
 * VAL-BM-001 through VAL-BM-017.
 */

import {
  BATTLEMECH_TONNAGE,
  ENGINE_RATING_INCREMENT,
  ENGINE_RATING_MIN,
} from '@/services/construction/constructionConstants';
import { CockpitType } from '@/types/construction/CockpitType';
import { GyroType } from '@/types/construction/GyroType';
import { configurationRegistry } from '@/types/construction/mechConfigRegistry';
import { ARM_ACTUATOR_NEEDS } from '@/types/equipment/PhysicalWeaponTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  type IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { isCombatMech } from '@/utils/validation/UnitCategoryMapper';

import {
  createRuleResult,
  createEmptyRuleResult,
  addRuleDiagnostic,
} from '../ruleResults';
import { BattleMechAmmoTechLevel } from './BattleMechAmmoTechLevel';
import { BattleMechArmorLimits } from './BattleMechArmorLimits';
import { BattleMechIntroductionYear } from './BattleMechIntroductionYear';
import {
  BattleMechCenterTorsoRoom,
  BattleMechLAMLimits,
  BattleMechLegGear,
  BattleMechSuperheavyGyro,
} from './BattleMechSpecialFrames';

const BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY = ValidationCategory.CONSTRUCTION;
const BATTLE_MECH_RULES_MOVEMENT_CATEGORY = ValidationCategory.MOVEMENT;

/** Engine rating max for BattleMechs per TechManual (higher than general limit) */
const ENGINE_RATING_MAX_BATTLEMECH = 500;

/**
 * VAL-BM-001: BattleMech Tonnage Range
 * Tonnage must be 10-200 tons and divisible by 5
 * (10-15 ultralight, 20-100 standard, 105-200 superheavy)
 */
export const BattleMechTonnageRange: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-001',
  name: 'BattleMech Tonnage Range',
  description:
    'BattleMech tonnage must be 10-200 tons and divisible by 5 (105-200 for superheavy)',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 10,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    const tonnage = unit.weight;
    const { min, max, step } = BATTLEMECH_TONNAGE;

    if (isCombatMech(unit.unitType)) {
      if (tonnage < min || tonnage > max) {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          `BattleMech tonnage must be between ${min} and ${max} tons (current: ${tonnage})`,
          {
            field: 'weight',
            expected: `${min}-${max}`,
            actual: String(tonnage),
            suggestion: `Select a valid tonnage between ${min} and ${max} tons`,
          },
        );
      } else if (tonnage % step !== 0) {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          `BattleMech tonnage must be divisible by ${step} (current: ${tonnage})`,
          {
            field: 'weight',
            expected: `divisible by ${step}`,
            actual: String(tonnage),
            suggestion: `Round tonnage to nearest valid value (${Math.round(tonnage / step) * step})`,
          },
        );
      }
    }

    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-002: Engine Rating Range
 * Engine rating must be 10-500 in multiples of 5
 */
export const BattleMechEngineRatingRange: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-002',
  name: 'Engine Rating Range',
  description: 'Engine rating must be 10-500 in multiples of 5',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 11,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];

    if (!isCombatMech(unit.unitType)) {
      return createEmptyRuleResult(this);
    }

    // Extract engine rating from engineType string if available
    // Format is typically "Standard 250", "XL 300", etc.
    const engineType = unit.engineType;
    if (!engineType) {
      return createEmptyRuleResult(this);
    }

    // Try to extract rating from engine type string
    const ratingMatch = engineType.match(/\d+/);
    if (ratingMatch) {
      const rating = parseInt(ratingMatch[0], 10);

      if (rating < ENGINE_RATING_MIN || rating > ENGINE_RATING_MAX_BATTLEMECH) {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          `Engine rating must be between ${ENGINE_RATING_MIN} and ${ENGINE_RATING_MAX_BATTLEMECH} (current: ${rating})`,
          {
            field: 'engineType',
            expected: `${ENGINE_RATING_MIN}-${ENGINE_RATING_MAX_BATTLEMECH}`,
            actual: String(rating),
            suggestion: `Select an engine with rating between ${ENGINE_RATING_MIN} and ${ENGINE_RATING_MAX_BATTLEMECH}`,
          },
        );
      } else if (rating % ENGINE_RATING_INCREMENT !== 0) {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          `Engine rating must be a multiple of ${ENGINE_RATING_INCREMENT} (current: ${rating})`,
          {
            field: 'engineType',
            expected: `multiple of ${ENGINE_RATING_INCREMENT}`,
            actual: String(rating),
            suggestion: `Round engine rating to ${Math.round(rating / ENGINE_RATING_INCREMENT) * ENGINE_RATING_INCREMENT}`,
          },
        );
      }
    }

    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-003: Engine Rating Matches Movement
 * Engine rating should equal tonnage × walk MP
 */
export const BattleMechEngineRatingMatch: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-003',
  name: 'Engine Rating Match',
  description: 'Engine rating must match tonnage × walk MP',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 12,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(_context: IUnitValidationContext): IUnitValidationRuleResult {
    // This requires walk MP which is not in IValidatableUnit yet
    // Will be enhanced when movement data is added
    return createEmptyRuleResult(this);
  },
};

/**
 * VAL-BM-004: OmniMech Pod Space Validation
 * OmniMech must have positive pod space available
 */
export const OmniMechPodSpace: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-004',
  name: 'OmniMech Pod Space',
  description: 'OmniMech must have pod space available for equipment',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 13,
  applicableUnitTypes: [UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const warnings: IUnitValidationError[] = [];

    if (unit.unitType === UnitType.OMNIMECH) {
      // OmniMech pod space validation will be enhanced
      // when pod space data is added to IValidatableUnit
    }

    return createRuleResult(this, { warnings });
  },
};

/**
 * VAL-BM-005: Minimum Walk MP
 * BattleMech must have at least 1 walk MP
 */
export const BattleMechMinimumWalkMP: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-005',
  name: 'Minimum Walk MP',
  description: 'BattleMech must have at least 1 walk MP',
  category: BATTLE_MECH_RULES_MOVEMENT_CATEGORY,
  priority: 14,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(_context: IUnitValidationContext): IUnitValidationRuleResult {
    // Movement data not in IValidatableUnit yet
    // Will be enhanced when movement is added
    return createEmptyRuleResult(this);
  },
};

/**
 * VAL-BM-006: Maximum Walk MP
 * BattleMech walk MP is limited by engine rating / tonnage
 */
export const BattleMechMaximumWalkMP: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-006',
  name: 'Maximum Walk MP',
  description: 'BattleMech walk MP cannot exceed engine rating / tonnage',
  category: BATTLE_MECH_RULES_MOVEMENT_CATEGORY,
  priority: 15,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(_context: IUnitValidationContext): IUnitValidationRuleResult {
    // Movement data not in IValidatableUnit yet
    return createEmptyRuleResult(this);
  },
};

/**
 * VAL-BM-007: Arm Actuator Requirements
 * Arm gear needs, or takes the place of, a lower arm or hand actuator
 * (TestMek.java:945-967). Quads are not checked there (TestMek.java:945).
 * ARM_ACTUATOR_NEEDS owns which gear asks what.
 */
export const BattleMechArmActuators: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-007',
  name: 'Arm Actuator Requirements',
  description:
    'Melee weapons and arm tools need the right lower arm and hand actuators',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 16,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const errors: IUnitValidationError[] = [];
    const frame = context.unit.mechFrame;
    if (
      !frame ||
      configurationRegistry.isQuadConfiguration(frame.configuration)
    )
      return createRuleResult(this, { errors });
    for (const arm of frame.arms) {
      for (const { equipmentId, name } of arm.mounts) {
        const needs = ARM_ACTUATOR_NEEDS[equipmentId];
        if (!needs) continue;
        const where = arm.location;
        const message =
          needs.replacesHand && arm.hand
            ? `${name} takes the place of the hand, so the ${where} cannot have a hand actuator.`
            : needs.replacesLowerArm && arm.lowerArm
              ? `${name} takes the place of the lower arm, so the ${where} cannot have a lower arm actuator.`
              : needs.requiresHand && !arm.hand
                ? `${name} needs a hand actuator in the ${where}.`
                : needs.requiresLowerArm && !arm.lowerArm
                  ? `${name} needs a lower arm actuator in the ${where}.`
                  : undefined;
        if (message) {
          addRuleDiagnostic(
            errors,
            this,
            UnitValidationSeverity.ERROR,
            message,
            { field: 'equipment' },
          );
        }
      }
    }
    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-008: Head Location Restrictions
 * Only cockpit, sensors, life support, and limited equipment in head
 */
export const BattleMechHeadRestrictions: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-008',
  name: 'Head Location Restrictions',
  description: 'Head location has limited equipment options',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 17,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(_context: IUnitValidationContext): IUnitValidationRuleResult {
    // Critical slot data not in IValidatableUnit yet
    return createEmptyRuleResult(this);
  },
};

/**
 * VAL-BM-009: Center Torso Requirements
 * Engine, gyro, and reactor shielding must be in CT
 */
export const BattleMechCTRequirements: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-009',
  name: 'Center Torso Requirements',
  description: 'Engine and gyro must occupy center torso slots',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 18,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const errors: IUnitValidationError[] = [];
    // MegaMek 48fcb2f64 TestMek.java:669-673: only interface cockpits omit gyros.
    if (
      context.unit.gyroType === GyroType.NONE &&
      context.unit.cockpitType !== CockpitType.INTERFACE
    ) {
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.ERROR,
        'A mech without a gyro requires an interface cockpit.',
        { field: 'gyroType' },
      );
    }
    return createRuleResult(this, { errors });
  },
};

/**
 * VAL-BM-010: XL Engine Side Torso Slots
 * XL engines require 3 slots in each side torso
 */
export const BattleMechXLEngineSlots: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-010',
  name: 'XL Engine Side Torso Slots',
  description: 'XL engines require 3 slots in each side torso',
  category: BATTLE_MECH_RULES_CONSTRUCTION_CATEGORY,
  priority: 19,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(_context: IUnitValidationContext): IUnitValidationRuleResult {
    // Critical slot data not in IValidatableUnit yet
    return createEmptyRuleResult(this);
  },
};

/**
 * All BattleMech-specific validation rules
 */
export const BATTLEMECH_RULES: readonly IUnitValidationRuleDefinition[] = [
  BattleMechTonnageRange,
  BattleMechEngineRatingRange,
  BattleMechEngineRatingMatch,
  OmniMechPodSpace,
  BattleMechMinimumWalkMP,
  BattleMechMaximumWalkMP,
  BattleMechArmActuators,
  BattleMechHeadRestrictions,
  BattleMechCTRequirements,
  BattleMechXLEngineSlots,
  BattleMechIntroductionYear,
  BattleMechAmmoTechLevel,
  BattleMechArmorLimits,
  BattleMechLAMLimits,
  BattleMechLegGear,
  BattleMechSuperheavyGyro,
  BattleMechCenterTorsoRoom,
];
