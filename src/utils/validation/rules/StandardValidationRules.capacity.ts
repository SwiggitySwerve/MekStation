import { mapEngineType } from '@/services/units/unitLoaderService/componentMappers';
import { TechBase } from '@/types/enums/TechBase';
import {
  IValidationRuleDefinition,
  IValidationRuleResult,
  IValidationContext,
  ValidationCategory,
  ValidationSeverity,
} from '@/types/validation/rules/ValidationRuleInterfaces';
import { getWeightFreeEngineHeatSinks } from '@/utils/construction/engineCalculations';

import { fail, pass } from './validationHelpers';

// ============================================================================
// SLOT VALIDATION RULES
// ============================================================================

/**
 * Total critical slots must not exceed 78
 */
export const TotalSlotsRule: IValidationRuleDefinition = {
  id: 'slots.total',
  name: 'Total Critical Slots',
  description: 'Validates that total critical slots do not exceed 78',
  category: ValidationCategory.SLOTS,
  priority: 10,

  validate(context: IValidationContext): IValidationRuleResult {
    const unit = context.unit as Record<string, unknown>;
    const criticalSlots = unit.criticalSlots as
      | Array<Record<string, unknown>>
      | undefined;

    if (!criticalSlots) {
      return pass(this.id);
    }

    // Count used slots
    let usedSlots = 0;
    for (const location of criticalSlots) {
      const slots = location.slots as
        | Array<Record<string, unknown>>
        | undefined;
      if (slots) {
        usedSlots += slots.filter((s) => s.content !== null).length;
      }
    }

    const maxSlots = 78;
    if (usedSlots > maxSlots) {
      return fail(this.id, [
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message: `Used critical slots (${usedSlots}) exceed maximum (${maxSlots})`,
          path: 'criticalSlots',
          expected: `<= ${maxSlots}`,
          actual: `${usedSlots}`,
        },
      ]);
    }

    return pass(this.id);
  },
};

// ============================================================================
// CONSTRUCTION VALIDATION RULES
// ============================================================================

/**
 * At least the engine's weight-free heat sinks are required (fusion 10,
 * fission 5, fuel cell 1, ICE 0). A missing or unrecognised engine type is
 * treated as standard fusion.
 */
export const MinimumHeatSinksRule: IValidationRuleDefinition = {
  id: 'construction.min_heat_sinks',
  name: 'Minimum Heat Sinks',
  description:
    "Validates that the unit has at least the engine's weight-free heat sinks",
  category: ValidationCategory.CONSTRUCTION,
  priority: 10,

  validate(context: IValidationContext): IValidationRuleResult {
    const unit = context.unit as Record<string, unknown>;
    const heatSinks = unit.heatSinks as Record<string, unknown> | undefined;

    if (!heatSinks) {
      return fail(this.id, [
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message: 'Heat sink configuration is missing',
          path: 'heatSinks',
        },
      ]);
    }

    const engineType = (unit.engine as Record<string, unknown> | undefined)
      ?.type;
    const minimum = getWeightFreeEngineHeatSinks(
      mapEngineType(
        typeof engineType === 'string' ? engineType : '',
        unit.techBase === TechBase.CLAN ? TechBase.CLAN : TechBase.INNER_SPHERE,
      ),
    );
    // Serialized units use count. Keep total authoritative for editor inputs.
    const field =
      heatSinks.total === undefined && heatSinks.count !== undefined
        ? 'count'
        : 'total';
    const total = heatSinks[field];
    if (
      typeof total !== 'number' ||
      !Number.isInteger(total) ||
      total < minimum
    ) {
      return fail(this.id, [
        {
          ruleId: this.id,
          ruleName: this.name,
          severity: ValidationSeverity.ERROR,
          category: this.category,
          message: `Minimum ${minimum} heat sinks required (have ${total ?? 0})`,
          path: `heatSinks.${field}`,
          expected: `>= ${minimum}`,
          actual: `${total ?? 0}`,
        },
      ]);
    }

    return pass(this.id);
  },
};
