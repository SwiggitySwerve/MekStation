import type { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';

import {
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  type UnitValidationSeverity,
  createUnitValidationError,
  createUnitValidationRuleResult,
} from '@/types/validation/UnitValidationInterfaces';

type RuleIdentity = Pick<IUnitValidationRuleDefinition, 'id' | 'name'>;
type RuleWithCategory = RuleIdentity & { category: ValidationCategory };

interface IRuleResultDiagnostics {
  readonly errors?: readonly IUnitValidationError[];
  readonly warnings?: readonly IUnitValidationError[];
  readonly infos?: readonly IUnitValidationError[];
}

type IRuleErrorOptions = Readonly<
  NonNullable<Parameters<typeof createUnitValidationError>[5]>
>;

export function createRuleResult(
  rule: RuleIdentity,
  diagnostics: IRuleResultDiagnostics = {},
): IUnitValidationRuleResult {
  return createUnitValidationRuleResult(
    rule.id,
    rule.name,
    [...(diagnostics.errors ?? [])],
    [...(diagnostics.warnings ?? [])],
    [...(diagnostics.infos ?? [])],
    0,
  );
}

export function createRuleError(
  rule: RuleWithCategory,
  severity: UnitValidationSeverity,
  message: string,
  options?: IRuleErrorOptions,
): IUnitValidationError {
  return createUnitValidationError(
    rule.id,
    rule.name,
    severity,
    rule.category,
    message,
    options,
  );
}

export function addRuleDiagnostic(
  diagnostics: IUnitValidationError[],
  rule: RuleWithCategory,
  severity: UnitValidationSeverity,
  message: string,
  options?: IRuleErrorOptions,
): void {
  diagnostics.push(createRuleError(rule, severity, message, options));
}
