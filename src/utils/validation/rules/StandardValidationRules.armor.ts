/**
 * Standard Validation Rules
 *
 * Implements the core validation rules for BattleMech construction.
 *
 * @spec openspec/specs/
 */
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import { ARMOR_STATUS } from '@/constants/armorStatus';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import {
  IValidationRuleDefinition,
  IValidationRuleResult,
  IValidationContext,
  IValidationError,
  ValidationCategory,
  ValidationSeverity,
} from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  getMaxHeadArmor,
  MAX_HEAD_ARMOR,
  SUPERHEAVY_MAX_HEAD_ARMOR,
} from '@/utils/construction/armorCalculations';

import { validateBattleMechArmorLimits } from '../mechArmorValidation';
import { fail, pass } from './validationHelpers';

/**
 * Armor maximum per location and armor-tonnage over-allocation
 * Delegates to the single BattleMech armor validation owner (`validateBattleMechArmorLimits`).
 */
export const ArmorMaximumRule: IValidationRuleDefinition = {
  id: 'construction.armor_max',
  name: 'Maximum Armor',
  description:
    'Validates that armor does not exceed location maximums or purchased armor tonnage',
  category: ValidationCategory.ARMOR,
  priority: 10,

  validate(context: IValidationContext): IValidationRuleResult {
    const unit = context.unit as Record<string, unknown>;
    const armorAllocation = unit.armorAllocation as
      | Record<string, number>
      | undefined;
    const structure = unit.structure as Record<string, unknown> | undefined;
    const structurePoints = structure?.points as
      | Record<string, number>
      | undefined;
    const tonnage =
      typeof unit.tonnage === 'number' && Number.isFinite(unit.tonnage)
        ? unit.tonnage
        : undefined;

    if (!armorAllocation || (!structurePoints && tonnage === undefined)) {
      return pass(this.id);
    }

    const armorTonnage =
      typeof unit.armorTonnage === 'number' &&
      Number.isFinite(unit.armorTonnage)
        ? unit.armorTonnage
        : undefined;
    const armorType =
      typeof unit.armorType === 'string' ? unit.armorType : undefined;
    const sourceArmorType =
      typeof unit.sourceArmorType === 'string'
        ? unit.sourceArmorType
        : undefined;
    const hasPatchworkArmor = unit.hasPatchworkArmor === true;
    const configuration = unit.configuration as MechConfiguration | undefined;
    const frankenStructure = unit.frankenStructure as
      | Pick<ISerializedStructure, 'locationTonnage'>
      | undefined;

    const issues = validateBattleMechArmorLimits({
      tonnage,
      configuration,
      frankenStructure,
      structurePoints,
      armorAllocation,
      armorTonnage,
      armorType,
      sourceArmorType,
      hasPatchworkArmor,
    });

    if (issues.length === 0) {
      return pass(this.id);
    }

    const errors: IValidationError[] = issues.map((issue) =>
      issue.kind === 'location-max'
        ? {
            ruleId: this.id,
            ruleName: this.name,
            severity: ValidationSeverity.ERROR,
            category: this.category,
            message: issue.message,
            path: `armorAllocation.${issue.locationKey}`,
            expected: `<= ${issue.max}`,
            actual: `${issue.actual}`,
          }
        : {
            ruleId: this.id,
            ruleName: this.name,
            severity: ValidationSeverity.ERROR,
            category: this.category,
            message: issue.message,
            path: 'armorTonnage',
            expected: `<= ${issue.availablePoints}`,
            actual: `${issue.allocatedPoints}`,
          },
    );

    return fail(this.id, errors);
  },
};

/**
 * Armor level warnings - warns when armor is LOW, errors when CRITICAL
 */
export const ArmorLevelRule: IValidationRuleDefinition = {
  id: 'armor.level',
  name: 'Armor Level',
  description: 'Warns when armor is low (20-40%), errors when critical (<20%)',
  category: ValidationCategory.ARMOR,
  priority: 20,

  validate(context: IValidationContext): IValidationRuleResult {
    const unit = context.unit as Record<string, unknown>;
    const armorAllocation = unit.armorAllocation as
      | Record<string, number>
      | undefined;
    const structure = unit.structure as Record<string, unknown> | undefined;

    if (!armorAllocation || !structure) {
      return pass(this.id);
    }

    const structurePoints = structure.points as
      | Record<string, number>
      | undefined;
    if (!structurePoints) {
      return pass(this.id);
    }

    const tonnage =
      typeof unit.tonnage === 'number' && Number.isFinite(unit.tonnage)
        ? unit.tonnage
        : undefined;
    const errors: IValidationError[] = [];
    const warnings: IValidationError[] = [];

    for (const [location, armor] of Object.entries(armorAllocation)) {
      if (location.includes('Rear')) continue;

      const isHead = location.toLowerCase().includes('head');
      const structureValue = structurePoints[location] ?? 0;
      const maxArmor = isHead
        ? tonnage !== undefined && tonnage > 0
          ? getMaxHeadArmor(tonnage)
          : structureValue >= 4
            ? SUPERHEAVY_MAX_HEAD_ARMOR
            : MAX_HEAD_ARMOR
        : structureValue * 2;

      if (maxArmor === 0) continue;

      const ratio = armor / maxArmor;

      if (ratio < ARMOR_STATUS.LOW.min) {
        errors.push({
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message: `${location} armor critically low (${Math.round(ratio * 100)}%)`,
          path: `armorAllocation.${location}`,
          suggestion: `Increase ${location} armor above ${Math.round(ARMOR_STATUS.LOW.min * 100)}%`,
        });
      } else if (ratio < ARMOR_STATUS.MODERATE.min) {
        warnings.push({
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.WARNING,
          category: this.category,
          message: `${location} armor is low (${Math.round(ratio * 100)}%)`,
          path: `armorAllocation.${location}`,
          suggestion: `Consider increasing ${location} armor above ${Math.round(ARMOR_STATUS.MODERATE.min * 100)}%`,
        });
      }
    }

    if (errors.length > 0) {
      return {
        ruleId: this.id,
        passed: false,
        errors,
        warnings,
        infos: [],
        executionTime: 0,
      };
    }

    if (warnings.length > 0) {
      return {
        ruleId: this.id,
        passed: true,
        errors: [],
        warnings,
        infos: [],
        executionTime: 0,
      };
    }

    return pass(this.id);
  },
};
