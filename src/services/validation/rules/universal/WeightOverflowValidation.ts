/**
 * VAL-UNIV-014: Weight Overflow Validation
 * ERROR: Total allocated weight exceeds maximum tonnage
 *
 * @spec openspec/specs/unit-validation-framework/spec.md
 */

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  IUnitValidationRuleDefinition,
  IUnitValidationContext,
  IUnitValidationRuleResult,
  IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import {
  evaluateUnitWeightInputs,
  hasCheckableUnitWeight,
  unitOverweightContextFromRecord,
} from '@/utils/validation/unitWeight';
import {
  formatUniversalOverweightDiagnostic,
  formatWeightExpectedLimit,
  isKilogramWeightDiagnostic,
} from '@/utils/validation/weightDiagnostics';

import {
  addRuleDiagnostic,
  createRuleResult,
  createEmptyRuleResult,
} from '../ruleResults';

const WEIGHT_OVERFLOW_VALIDATION_WEIGHT_CATEGORY = ValidationCategory.WEIGHT;

/**
 * VAL-UNIV-014: Weight Overflow Validation
 */
export const WeightOverflowValidation: IUnitValidationRuleDefinition = {
  id: 'VAL-UNIV-014',
  name: 'Weight Overflow Validation',
  description: 'Validate total weight does not exceed maximum tonnage',
  category: WEIGHT_OVERFLOW_VALIDATION_WEIGHT_CATEGORY,
  applicableUnitTypes: 'ALL',
  priority: 14,

  canValidate(context: IUnitValidationContext): boolean {
    return hasCheckableUnitWeight(
      context.unit.allocatedWeight,
      context.unit.maxWeight,
    );
  },

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const errors: IUnitValidationError[] = [];
    const overweightContext = unitOverweightContextFromRecord(unit);
    const evaluation = evaluateUnitWeightInputs(
      unit.allocatedWeight,
      unit.maxWeight,
      overweightContext,
    );

    if (evaluation.kind === 'skipped') {
      return createEmptyRuleResult(this);
    }

    const kilogramStandard = isKilogramWeightDiagnostic(
      unit.maxWeight,
      overweightContext,
    );
    const { limit } = evaluation.assessment;

    if (evaluation.kind === 'invalid') {
      if (evaluation.capacityIssue) {
        const { reason, actual } = evaluation.capacityIssue;
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          reason === 'non-positive'
            ? `Maximum tonnage (${actual} tons) must be a positive finite number`
            : 'Maximum tonnage is unavailable',
          {
            field: 'maxWeight',
            expected:
              reason === 'non-positive'
                ? '> 0 tons'
                : 'positive finite tonnage',
            actual: reason === 'non-positive' ? `${actual} tons` : actual,
            suggestion: 'Ensure maximum tonnage is a positive finite number',
          },
        );
      }
      if (evaluation.usedIssue) {
        const { reason, actual } = evaluation.usedIssue;
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          reason === 'negative'
            ? `Allocated weight (${actual} tons) cannot be negative`
            : 'Allocated weight is unavailable',
          {
            field: 'allocatedWeight',
            expected: Number.isFinite(limit)
              ? formatWeightExpectedLimit(limit, {
                  kilogramStandard,
                  includeTonWord: true,
                })
              : reason === 'negative'
                ? '>= 0 tons'
                : 'non-negative finite weight',
            actual: reason === 'negative' ? `${actual} tons` : actual,
            suggestion:
              'Ensure allocated weight is a non-negative finite number',
          },
        );
      }
      return createRuleResult(this, { errors });
    }

    if (evaluation.kind === 'overweight') {
      const diagnostic = formatUniversalOverweightDiagnostic(
        evaluation.assessment,
        kilogramStandard,
      );
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.CRITICAL_ERROR,
        diagnostic.message,
        {
          field: 'weight',
          expected: diagnostic.expected,
          actual: diagnostic.actual,
          suggestion: diagnostic.suggestion,
        },
      );
    }

    return createRuleResult(this, { errors });
  },
};
