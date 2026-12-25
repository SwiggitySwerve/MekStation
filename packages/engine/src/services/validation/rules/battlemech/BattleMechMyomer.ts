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

/**
 * VAL-BM-018: a 'Mech has one kind of advanced myomer, and none together with
 * MASC (TestMek.java:870-880,914-920,1401-1404). A supercharger is no MASC.
 */
export const BattleMechMyomer: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-018',
  name: 'Myomer Conflicts',
  description:
    'Only one type of advanced myomer can be mounted, and none together with MASC',
  category: ValidationCategory.EQUIPMENT,
  priority: 27,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate({ unit }: IUnitValidationContext): IUnitValidationRuleResult {
    const errors: IUnitValidationError[] = [];
    const refuse = (message: string): void =>
      addRuleDiagnostic(errors, this, UnitValidationSeverity.ERROR, message, {
        field: 'equipment',
      });
    const { myomers = [], masc = false } = unit.mechFrame ?? {};
    const mounted = myomers.join(' and ');
    if (myomers.length > 1) {
      refuse(`Only one type of myomer can be mounted, not ${mounted}.`);
    }
    if (masc && myomers.length > 0) {
      refuse(`MASC cannot be combined with ${mounted}.`);
    }
    return createRuleResult(this, { errors });
  },
};
