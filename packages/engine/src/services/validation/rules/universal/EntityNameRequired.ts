/**
 * VAL-UNIV-002: Entity Name Required
 */

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  UnitValidationSeverity,
  type IUnitValidationError,
} from '@/types/validation/UnitValidationInterfaces';

import { createRuleResult, addRuleDiagnostic } from '../ruleResults';

export const EntityNameRequired: IUnitValidationRuleDefinition = {
  id: 'VAL-UNIV-002',
  name: 'Entity Name Required',
  description: 'All units must have non-empty name',
  category: ValidationCategory.CONSTRUCTION,
  applicableUnitTypes: 'ALL',
  priority: 2,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const entityNameRequiredDiagnostics: IUnitValidationError[] = [];

    if (!unit.name || unit.name.trim() === '') {
      addRuleDiagnostic(
        entityNameRequiredDiagnostics,
        this,
        UnitValidationSeverity.ERROR,
        'Entity must have non-empty name',
        { field: 'name', suggestion: 'Provide a valid name for the entity' },
      );
    }

    return createRuleResult(this, { errors: entityNameRequiredDiagnostics });
  },
};
