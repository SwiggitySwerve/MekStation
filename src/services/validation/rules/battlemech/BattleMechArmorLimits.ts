/**
 * VAL-BM-013: BattleMech Armor Limits
 *
 * Enforces MegaMek `TestMek.correctArmor` (`48fcb2f64`, `TestMek.java:682-712`,
 * called at `:757` when `showCorrectArmor()` is true):
 * - Per-location maximum: Head <= 9 (<= 12 for superheavy, `weight > 100`),
 *   every other location `front + rear <= 2 * internalStructure` (respecting
 *   Quad/QuadVee front-leg structure, Tripod center leg, and FrankenMek donor
 *   location tonnages).
 * - Non-patchwork armor-tonnage over-allocation: when purchased `armorTonnage`
 *   and a uniform `armorType` are present, `totalArmorPoints <= floor(armorTonnage * pointsPerTon)`.
 *
 * @spec openspec/specs/unit-validation-framework/spec.md
 */

import type { BattleMechArmorValidationContext } from '@/utils/validation/mechValidationProjection.types';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  type IValidatableUnit,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { validateBattleMechArmorLimits } from '@/utils/validation/mechArmorValidation';
import { isCombatMech } from '@/utils/validation/UnitCategoryMapper';

import {
  addRuleDiagnostic,
  createEmptyRuleResult,
  createRuleResult,
} from '../ruleResults';

function readMechArmorContext(
  unit: IValidatableUnit,
): BattleMechArmorValidationContext {
  const extended = unit as IValidatableUnit &
    Partial<BattleMechArmorValidationContext>;
  return {
    armorTonnage:
      typeof extended.armorTonnage === 'number' &&
      Number.isFinite(extended.armorTonnage)
        ? extended.armorTonnage
        : undefined,
    configuration: extended.configuration,
    sourceArmorType:
      typeof extended.sourceArmorType === 'string'
        ? extended.sourceArmorType
        : undefined,
    hasPatchworkArmor: extended.hasPatchworkArmor === true,
    frankenStructure: extended.frankenStructure,
  };
}

/**
 * VAL-BM-013: BattleMech Armor Limits
 */
export const BattleMechArmorLimits: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-013',
  name: 'BattleMech Armor Limits',
  description:
    'BattleMech per-location armor must not exceed location maxima and total armor must not exceed armor tonnage',
  category: ValidationCategory.ARMOR,
  priority: 22,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  canValidate(context: IUnitValidationContext): boolean {
    if (!isCombatMech(context.unit.unitType)) {
      return false;
    }
    const armorContext = readMechArmorContext(context.unit);
    return (
      context.unit.armorByLocation !== undefined ||
      (armorContext.armorTonnage !== undefined &&
        context.unit.totalArmorPoints !== undefined)
    );
  },

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    if (!isCombatMech(unit.unitType)) {
      return createEmptyRuleResult(this);
    }

    const armorContext = readMechArmorContext(unit);
    const issues = validateBattleMechArmorLimits({
      tonnage: unit.weight > 0 ? unit.weight : undefined,
      configuration: armorContext.configuration,
      frankenStructure: armorContext.frankenStructure,
      armorByLocation: unit.armorByLocation,
      totalArmorPoints: unit.totalArmorPoints,
      armorTonnage: armorContext.armorTonnage,
      armorType: unit.armorType,
      sourceArmorType: armorContext.sourceArmorType,
      hasPatchworkArmor: armorContext.hasPatchworkArmor,
    });

    if (issues.length === 0) {
      return createEmptyRuleResult(this);
    }

    const errors: IUnitValidationError[] = [];
    for (const issue of issues) {
      if (issue.kind === 'location-max') {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.ERROR,
          issue.message,
          {
            field: `armorAllocation.${issue.locationKey}`,
            expected: `<= ${issue.max}`,
            actual: String(issue.actual),
            suggestion: `Reduce ${issue.displayName} armor to at most ${issue.max}`,
            details: {
              values: {
                actual: issue.actual,
                max: issue.max,
                ...(issue.front !== undefined ? { front: issue.front } : {}),
                ...(issue.rear !== undefined ? { rear: issue.rear } : {}),
              },
              locations: [issue.locationKey],
            },
          },
        );
      } else {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.ERROR,
          issue.message,
          {
            field: 'armorTonnage',
            expected: `<= ${issue.availablePoints}`,
            actual: String(issue.allocatedPoints),
            suggestion:
              'Increase armor tonnage or reduce allocated armor points',
            details: {
              values: {
                actual: issue.allocatedPoints,
                max: issue.availablePoints,
                armorTonnage: issue.armorTonnage,
              },
              armorType: issue.armorType,
            },
          },
        );
      }
    }

    return createRuleResult(this, { errors });
  },
};
