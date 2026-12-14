import {
  IValidationRuleDefinition,
  IValidationRuleResult,
  IValidationContext,
  IValidationError,
  ValidationCategory,
  ValidationSeverity,
} from '@/types/validation/rules/ValidationRuleInterfaces';

import {
  evaluateUnitWeightInputs,
  inspectUsedWeightInput,
  unitOverweightContextFromRecord,
} from '../unitWeight';
import {
  formatRemainingWeightWarning,
  formatStandardOverweightDiagnostic,
  formatWeightExpectedLimit,
  formatWeightRoundingExpected,
  isKilogramWeightDiagnostic,
} from '../weightDiagnostics';
import { fail, pass, warn } from './validationHelpers';

// ============================================================================
// WEIGHT VALIDATION RULES
// ============================================================================

/**
 * Total weight must not exceed tonnage
 */
export const TotalWeightRule: IValidationRuleDefinition = {
  id: 'weight.total',
  name: 'Total Weight',
  description: 'Validates that total weight does not exceed unit tonnage',
  category: ValidationCategory.WEIGHT,
  priority: 10,

  validate(context: IValidationContext): IValidationRuleResult {
    const unit = context.unit as Record<string, unknown>;
    const overweightContext = unitOverweightContextFromRecord(unit);
    const evaluation = evaluateUnitWeightInputs(
      unit.totalWeight,
      unit.tonnage,
      overweightContext,
    );

    if (evaluation.kind === 'skipped') {
      return pass(this.id);
    }

    const kilogramStandard = isKilogramWeightDiagnostic(
      unit.tonnage,
      overweightContext,
    );
    const { limit, remaining } = evaluation.assessment;

    if (evaluation.kind === 'invalid') {
      const violations: IValidationError[] = [];
      if (evaluation.capacityIssue) {
        const { reason, actual } = evaluation.capacityIssue;
        violations.push({
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message:
            reason === 'non-positive'
              ? `Tonnage (${actual}t) must be a positive finite number`
              : 'Tonnage is unavailable',
          path: 'tonnage',
          expected:
            reason === 'non-positive' ? '> 0' : 'positive finite tonnage',
          actual,
          suggestion: 'Ensure tonnage is a positive finite number',
        });
      }
      if (evaluation.usedIssue) {
        const { reason, actual } = evaluation.usedIssue;
        violations.push({
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message:
            reason === 'negative'
              ? `Total weight (${actual}t) cannot be negative`
              : 'Total weight is unavailable',
          path: 'totalWeight',
          expected: Number.isFinite(limit)
            ? formatWeightExpectedLimit(limit, { kilogramStandard })
            : reason === 'negative'
              ? '>= 0'
              : 'non-negative finite weight',
          actual,
          suggestion: 'Ensure total weight is a non-negative finite number',
        });
      }
      return fail(this.id, violations);
    }

    if (evaluation.kind === 'overweight') {
      const diagnostic = formatStandardOverweightDiagnostic(
        evaluation.assessment,
        kilogramStandard,
      );
      return fail(this.id, [
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message: diagnostic.message,
          path: 'totalWeight',
          expected: diagnostic.expected,
          actual: diagnostic.actual,
          suggestion: diagnostic.suggestion,
        },
      ]);
    }

    // Warn if very close to design capacity
    if (remaining > 0 && remaining < 0.5) {
      return warn(this.id, [
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.WARNING,
          category: this.category,
          message: formatRemainingWeightWarning(remaining, kilogramStandard),
          path: 'totalWeight',
        },
      ]);
    }

    return pass(this.id);
  },
};

/**
 * Total weight must be a valid non-negative finite mass measurable at
 * MekStation's local precision (1 kg for kilogram-standard families, 0.01 t
 * otherwise; design.md:31-35; construction-rules-core/spec.md:31). Half-ton
 * verifier ceilings are reference-only and never warn on legal allocations
 * such as 49.75 t.
 */
export const WeightRoundingRule: IValidationRuleDefinition = {
  id: 'weight.rounding',
  name: 'Weight Rounding',
  description:
    'Validates that total weight is a valid non-negative mass at unit precision',
  category: ValidationCategory.WEIGHT,
  priority: 20,

  validate(context: IValidationContext): IValidationRuleResult {
    const unit = context.unit as Record<string, unknown>;
    const rawTotalWeight = unit.totalWeight;

    if (rawTotalWeight === undefined) {
      return pass(this.id);
    }

    const issue = inspectUsedWeightInput(rawTotalWeight);
    if (issue) {
      const kilogramStandard = isKilogramWeightDiagnostic(
        unit.tonnage,
        unitOverweightContextFromRecord(unit),
      );
      return fail(this.id, [
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message:
            issue.reason === 'negative'
              ? `Total weight (${issue.actual}t) cannot be negative`
              : 'Total weight is unavailable for rounding validation',
          path: 'totalWeight',
          expected:
            issue.reason === 'negative'
              ? '>= 0'
              : formatWeightRoundingExpected(kilogramStandard),
          actual: issue.actual,
        },
      ]);
    }

    return pass(this.id);
  },
};
