import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { c3NetworkErrors } from '@/utils/equipment/c3Equipment';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

/** VAL-BM-019: one C3 network per 'Mech; `c3NetworkErrors` owns the rule. */
export const BattleMechC3Network: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-019',
  name: 'C3 Network',
  description: 'Only one C3 network can be mounted',
  category: ValidationCategory.EQUIPMENT,
  priority: 28,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate({ unit }: IUnitValidationContext): IUnitValidationRuleResult {
    const errors: IUnitValidationError[] = [];
    const mounts = unit.mountedEquipment ?? [];
    for (const message of c3NetworkErrors(mounts.map((m) => m.equipmentId))) {
      addRuleDiagnostic(errors, this, UnitValidationSeverity.ERROR, message, {
        field: 'equipment',
      });
    }
    return createRuleResult(this, { errors });
  },
};
