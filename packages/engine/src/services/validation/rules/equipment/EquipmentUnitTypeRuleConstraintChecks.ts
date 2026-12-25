import { EquipmentBehaviorFlag } from '@/types/enums/EquipmentFlag';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  type IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import { createRuleResult, addRuleDiagnostic } from '../ruleResults';

const EQUIPMENT_UNIT_TYPE_RULE_CONSTRAINT_CHECKS_EQUIPMENT_CATEGORY =
  ValidationCategory.EQUIPMENT;

interface IRequiredEquipment {
  readonly unitTypes: readonly UnitType[];
  readonly requiredEquipment: string;
  readonly minQuantity: number;
  readonly condition?: string;
  readonly suggestion: string;
}

const REQUIRED_EQUIPMENT: readonly IRequiredEquipment[] = [
  {
    unitTypes: [
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
    ],
    requiredEquipment: EquipmentBehaviorFlag.HeatSink,
    minQuantity: 10,
    condition: 'Unless using an engine with 10+ integral heat sinks',
    suggestion: 'Add heat sinks to meet the minimum requirement of 10',
  },
];

export const RequiredEquipmentCheck: IUnitValidationRuleDefinition = {
  id: 'VAL-EQUIP-UNIT-005',
  name: 'Required Equipment Check',
  description: 'Validates required equipment is present for unit type',
  category: EQUIPMENT_UNIT_TYPE_RULE_CONSTRAINT_CHECKS_EQUIPMENT_CATEGORY,
  applicableUnitTypes: 'ALL',
  priority: 104,

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const unit = context.unit as {
      heatSinkCount?: number;
    };
    const warnings: IUnitValidationError[] = [];

    const unitType = context.unitType;

    for (const requirement of REQUIRED_EQUIPMENT) {
      if (!requirement.unitTypes.includes(unitType)) {
        continue;
      }

      if (requirement.requiredEquipment === EquipmentBehaviorFlag.HeatSink) {
        const heatSinkCount = unit.heatSinkCount ?? 0;

        if (heatSinkCount < requirement.minQuantity) {
          addRuleDiagnostic(
            warnings,
            this,
            UnitValidationSeverity.WARNING,
            `${unitType} requires minimum ${requirement.minQuantity} heat sinks`,
            {
              field: 'heatSinkCount',
              expected: `>= ${requirement.minQuantity}`,
              actual: String(heatSinkCount),
              suggestion: requirement.suggestion,
              details: {
                condition: requirement.condition,
              },
            },
          );
        }
      }
    }

    return createRuleResult(this, { warnings });
  },
};
