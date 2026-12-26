/**
 * BattleMech-Specific Validation Rules
 *
 * Rules that apply ONLY to BattleMech and OmniMech unit types.
 * These add to the generic Mech category rules the
 * BattleMech-specific constraints from the TechManual.
 *
 * This file holds VAL-BM-001, 002, 007 and 009 and lists them with VAL-BM-011
 * to 021 from the sibling files.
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

import { createRuleResult, addRuleDiagnostic } from '../ruleResults';
import { BattleMechAmmoTechLevel } from './BattleMechAmmoTechLevel';
import { BattleMechArmorLimits } from './BattleMechArmorLimits';
import { BattleMechC3Network } from './BattleMechC3Network';
import { BattleMechFrankenMek } from './BattleMechFrankenMek';
import { BattleMechIndustrialEquipment } from './BattleMechIndustrialEquipment';
import { BattleMechIntroductionYear } from './BattleMechIntroductionYear';
import { BattleMechMyomer } from './BattleMechMyomer';
import {
  BattleMechCenterTorsoRoom,
  BattleMechLAMLimits,
  BattleMechLegGear,
  BattleMechSuperheavyGyro,
} from './BattleMechSpecialFrames';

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
  category: ValidationCategory.CONSTRUCTION,
  priority: 10,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    const tonnage = unit.weight;
    const { min, max, step } = BATTLEMECH_TONNAGE;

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

    return createRuleResult(this, { errors });
  },
};

export const BattleMechEngineRatingRange: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-002',
  name: 'Engine Rating Range',
  description: 'Engine rating must be 10-500 in multiples of 5',
  category: ValidationCategory.CONSTRUCTION,
  priority: 11,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];

    const rating = unit.engineRating;
    if (rating === undefined) {
      return createRuleResult(this);
    }

    if (rating < ENGINE_RATING_MIN || rating > ENGINE_RATING_MAX_BATTLEMECH) {
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.CRITICAL_ERROR,
        `Engine rating must be between ${ENGINE_RATING_MIN} and ${ENGINE_RATING_MAX_BATTLEMECH} (current: ${rating})`,
        {
          field: 'engineRating',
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
          field: 'engineRating',
          expected: `multiple of ${ENGINE_RATING_INCREMENT}`,
          actual: String(rating),
          suggestion: `Round engine rating to ${Math.round(rating / ENGINE_RATING_INCREMENT) * ENGINE_RATING_INCREMENT}`,
        },
      );
    }

    return createRuleResult(this, { errors });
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
  category: ValidationCategory.CONSTRUCTION,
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
 * VAL-BM-009: Center Torso Requirements
 * Only a 'Mech with an interface cockpit may go without a gyro
 */
export const BattleMechCTRequirements: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-009',
  name: 'Center Torso Requirements',
  description: 'Engine and gyro must occupy center torso slots',
  category: ValidationCategory.CONSTRUCTION,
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
 * All BattleMech-specific validation rules
 */
export const BATTLEMECH_RULES: readonly IUnitValidationRuleDefinition[] = [
  BattleMechTonnageRange,
  BattleMechEngineRatingRange,
  BattleMechArmActuators,
  BattleMechCTRequirements,
  BattleMechIntroductionYear,
  BattleMechAmmoTechLevel,
  BattleMechArmorLimits,
  BattleMechLAMLimits,
  BattleMechLegGear,
  BattleMechSuperheavyGyro,
  BattleMechCenterTorsoRoom,
  BattleMechMyomer,
  BattleMechIndustrialEquipment,
  BattleMechC3Network,
  BattleMechFrankenMek,
];
