/** VAL-BM-020: what MegaMek refuses in a FrankenMek; see `frankenMekFaults`. */
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

export const BattleMechFrankenMek: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-020',
  name: 'FrankenMek Parts',
  description:
    'The parts of a FrankenMek must fit its center torso and carry the slots of their own structure type',
  category: ValidationCategory.CONSTRUCTION,
  priority: 29,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const errors: IUnitValidationError[] = [];
    for (const fault of context.unit.mechFrame?.frankenFaults ?? []) {
      addRuleDiagnostic(errors, this, UnitValidationSeverity.ERROR, fault, {
        field: 'frankenStructure',
      });
    }
    return createRuleResult(this, { errors });
  },
};
