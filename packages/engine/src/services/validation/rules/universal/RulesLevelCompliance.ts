/**
 * VAL-UNIV-012: Rules Level Compliance
 */

import { compareRulesLevels } from '@/types/enums/RulesLevel';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  UnitValidationSeverity,
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  type IUnitValidationError,
} from '@/types/validation/UnitValidationInterfaces';

import {
  createEmptyRuleResult,
  addRuleDiagnostic,
  createRuleResult,
} from '../ruleResults';

export const RulesLevelCompliance: IUnitValidationRuleDefinition = {
  id: 'VAL-UNIV-012',
  name: 'Rules Level Compliance',
  description: 'Unit rules level must not exceed filter',
  category: ValidationCategory.CONSTRUCTION,
  applicableUnitTypes: 'ALL',
  priority: 12,

  canValidate(context: IUnitValidationContext): boolean {
    // Only validate if rules level filter is specified
    return context.rulesLevelFilter !== undefined;
  },

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit, rulesLevelFilter } = context;
    const errors: IUnitValidationError[] = [];

    if (rulesLevelFilter === undefined) {
      return createEmptyRuleResult(this);
    }

    if (compareRulesLevels(unit.rulesLevel, rulesLevelFilter) > 0) {
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.ERROR,
        `Unit rules level ${unit.rulesLevel} exceeds allowed level ${rulesLevelFilter}`,
        {
          field: 'rulesLevel',
          expected: `<= ${rulesLevelFilter}`,
          actual: unit.rulesLevel,
          suggestion: 'Change rules level filter or select a different unit',
        },
      );
    }

    return createRuleResult(this, { errors });
  },
};
