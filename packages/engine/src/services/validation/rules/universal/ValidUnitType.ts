/**
 * VAL-UNIV-003: Valid Unit Type
 */

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  UnitValidationSeverity,
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  type IUnitValidationError,
} from '@/types/validation/UnitValidationInterfaces';
import { isValidUnitType } from '@/utils/validation/UnitCategoryMapper';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

export const ValidUnitType: IUnitValidationRuleDefinition = {
  id: 'VAL-UNIV-003',
  name: 'Valid Unit Type',
  description: 'Unit type must be valid UnitType enum value',
  category: ValidationCategory.CONSTRUCTION,
  applicableUnitTypes: 'ALL',
  priority: 3,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const validUnitTypeDiagnostics: IUnitValidationError[] = [];

    if (!isValidUnitType(unit.unitType)) {
      addRuleDiagnostic(
        validUnitTypeDiagnostics,
        this,
        UnitValidationSeverity.ERROR,
        'Unit type must be valid UnitType enum value',
        {
          field: 'unitType',
          actual: String(unit.unitType),
          suggestion: 'Select a valid unit type',
        },
      );
    }

    return createRuleResult(this, { errors: validUnitTypeDiagnostics });
  },
};
