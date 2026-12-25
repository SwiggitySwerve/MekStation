import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { needsIndustrialMech } from '@/utils/construction/industrialEquipment';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

/** VAL-BM-020: equipment that only an IndustrialMech mounts (TestMek.java:1095-1102). */
export const BattleMechIndustrialEquipment: IUnitValidationRuleDefinition = {
  id: 'VAL-BM-020',
  name: 'IndustrialMech Equipment',
  description: 'Some equipment can be mounted by an IndustrialMech only',
  category: ValidationCategory.EQUIPMENT,
  priority: 28,
  applicableUnitTypes: [UnitType.BATTLEMECH, UnitType.OMNIMECH],

  validate({ unit }: IUnitValidationContext): IUnitValidationRuleResult {
    const errors: IUnitValidationError[] = [];
    const names = new Map(
      (unit.mountedEquipment ?? [])
        .filter((mount) =>
          needsIndustrialMech(mount.equipmentId, unit.internalStructureType),
        )
        .map((mount) => [
          mount.equipmentId,
          unit.equipmentCatalog?.find((item) => item.id === mount.equipmentId)
            ?.name ?? mount.equipmentId,
        ]),
    );
    for (const name of names.values())
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.ERROR,
        `Only an IndustrialMech can mount ${name}.`,
        { field: 'equipment' },
      );
    return createRuleResult(this, { errors });
  },
};
