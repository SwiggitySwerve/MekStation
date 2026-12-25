/**
 * Mech Category Validation Rules
 *
 * Rules that apply to Mech category units (BattleMech, OmniMech, IndustrialMech, ProtoMech).
 * VAL-MECH-001 through VAL-MECH-006.
 */

import { mapEngineType } from '@/services/units/unitLoaderService/componentMappers';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  UnitValidationSeverity,
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  type IUnitValidationError,
} from '@/types/validation/UnitValidationInterfaces';
import { getWeightFreeEngineHeatSinks } from '@/utils/construction/engineCalculations';
import { formatTonnage } from '@/utils/physical/tonnage';
import {
  isMechType,
  requiresMinimumHeatSinks,
} from '@/utils/validation/UnitCategoryMapper';
import { evaluateUnitWeightInputs } from '@/utils/validation/unitWeight';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

const MECH_CATEGORY_RULES_HEAT_CATEGORY = ValidationCategory.HEAT;

const MECH_UNIT_TYPES = [
  UnitType.BATTLEMECH,
  UnitType.OMNIMECH,
  UnitType.INDUSTRIALMECH,
  UnitType.PROTOMECH,
];

interface IRequiredComponent {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly priority: number;
  readonly applicableUnitTypes: readonly UnitType[];
  readonly field:
    | 'engineType'
    | 'gyroType'
    | 'cockpitType'
    | 'internalStructureType';
  readonly message: string;
  readonly suggestion: string;
}

/**
 * Builds a construction rule that reports `message` as a critical error when the
 * unit's `field` is empty. The registry limits it to `applicableUnitTypes`.
 */
function requiredComponentRule({
  field,
  message,
  suggestion,
  ...identity
}: IRequiredComponent): IUnitValidationRuleDefinition {
  return {
    ...identity,
    category: ValidationCategory.CONSTRUCTION,

    validate(context: IUnitValidationContext): IUnitValidationRuleResult {
      const errors: IUnitValidationError[] = [];

      if (!context.unit[field]) {
        addRuleDiagnostic(
          errors,
          this,
          UnitValidationSeverity.CRITICAL_ERROR,
          message,
          { field, suggestion },
        );
      }

      return createRuleResult(this, { errors });
    },
  };
}

export const MechEngineRequired = requiredComponentRule({
  id: 'VAL-MECH-001',
  name: 'Engine Required',
  description: 'All Mech category units must have an engine',
  priority: 20,
  applicableUnitTypes: MECH_UNIT_TYPES,
  field: 'engineType',
  message: 'Engine required',
  suggestion: 'Select an engine for the unit',
});

// ProtoMechs are left out: they need no gyro.
export const MechGyroRequired = requiredComponentRule({
  id: 'VAL-MECH-002',
  name: 'Gyro Required',
  description: 'BattleMech, OmniMech, and IndustrialMech require a gyro',
  priority: 21,
  applicableUnitTypes: [
    UnitType.BATTLEMECH,
    UnitType.OMNIMECH,
    UnitType.INDUSTRIALMECH,
  ],
  field: 'gyroType',
  message: 'Gyro required',
  suggestion: 'Select a gyro for the unit',
});

export const MechCockpitRequired = requiredComponentRule({
  id: 'VAL-MECH-003',
  name: 'Cockpit Required',
  description: 'All Mech category units must have a cockpit',
  priority: 22,
  applicableUnitTypes: MECH_UNIT_TYPES,
  field: 'cockpitType',
  message: 'Cockpit required',
  suggestion: 'Select a cockpit for the unit',
});

export const MechStructureRequired = requiredComponentRule({
  id: 'VAL-MECH-004',
  name: 'Internal Structure Required',
  description: 'All Mech category units must have internal structure',
  priority: 23,
  applicableUnitTypes: MECH_UNIT_TYPES,
  field: 'internalStructureType',
  message: 'Internal structure required',
  suggestion: 'Select internal structure type for the unit',
});

/**
 * VAL-MECH-005: Minimum Heat Sinks (BattleMech/OmniMech/IndustrialMech)
 */
export const MechMinimumHeatSinks: IUnitValidationRuleDefinition = {
  id: 'VAL-MECH-005',
  name: 'Minimum Heat Sinks',
  description: "A 'Mech must have at least the engine's weight-free heat sinks",
  category: MECH_CATEGORY_RULES_HEAT_CATEGORY,
  priority: 24,
  applicableUnitTypes: [
    UnitType.BATTLEMECH,
    UnitType.OMNIMECH,
    UnitType.INDUSTRIALMECH,
  ],

  canValidate(context: IUnitValidationContext): boolean {
    return requiresMinimumHeatSinks(context.unitType);
  },

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const warnings: IUnitValidationError[] = [];

    if (isMechType(unit.unitType) && requiresMinimumHeatSinks(unit.unitType)) {
      const heatSinkCount = unit.heatSinkCount ?? 0;
      // A missing engine type maps to standard fusion (10).
      const minimumHeatSinks = getWeightFreeEngineHeatSinks(
        mapEngineType(unit.engineType ?? '', unit.techBase),
      );

      if (heatSinkCount < minimumHeatSinks) {
        addRuleDiagnostic(
          warnings,
          this,
          UnitValidationSeverity.WARNING,
          `Unit should have at least ${minimumHeatSinks} heat sinks (current: ${heatSinkCount})`,
          {
            field: 'heatSinkCount',
            expected: `>= ${minimumHeatSinks}`,
            actual: String(heatSinkCount),
            suggestion: `Add ${minimumHeatSinks - heatSinkCount} more heat sinks`,
          },
        );
      }
    }

    return createRuleResult(this, { warnings });
  },
};

/**
 * VAL-MECH-006: a 'Mech lighter than its tonnage is legal, but wastes weight.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 has this check and leaves it
 * off: `TestEntity.correctWeight` (TestEntity.java:1078-1094, called with the
 * options at :1063-1065 and by TestMek.java:742) skips it while
 * `showUnderweighted` is false (TestXMLOption.java:64), and its
 * `minUnderweight` lets 1 t pass (:61). UnitVerifierOptions.xml sets both
 * values the same for 'Mechs. We warn from the first unused hundredth of a ton.
 */
export const MechUnusedTonnage: IUnitValidationRuleDefinition = {
  id: 'VAL-MECH-006',
  name: 'Unused Tonnage',
  description: "Warn when a 'Mech weighs less than its tonnage",
  category: ValidationCategory.WEIGHT,
  priority: 25,
  applicableUnitTypes: [
    UnitType.BATTLEMECH,
    UnitType.OMNIMECH,
    UnitType.INDUSTRIALMECH,
  ],

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { allocatedWeight, maxWeight } = context.unit;
    const warnings: IUnitValidationError[] = [];
    const evaluation = evaluateUnitWeightInputs(allocatedWeight, maxWeight);

    if (evaluation.kind === 'valid' && evaluation.assessment.remaining > 0) {
      const { allocated, design, remaining } = evaluation.assessment;
      addRuleDiagnostic(
        warnings,
        this,
        UnitValidationSeverity.WARNING,
        `Unit is under its tonnage by ${formatTonnage(remaining, 1)} tons (${formatTonnage(allocated, 1)}/${formatTonnage(design)} tons)`,
        {
          field: 'weight',
          expected: `${formatTonnage(design)} tons`,
          actual: `${formatTonnage(allocated, 1)} tons`,
          suggestion: 'Add equipment or armor to use the remaining weight',
        },
      );
    }

    return createRuleResult(this, { warnings });
  },
};

/**
 * All mech category validation rules
 */
export const MECH_CATEGORY_RULES: readonly IUnitValidationRuleDefinition[] = [
  MechEngineRequired,
  MechGyroRequired,
  MechCockpitRequired,
  MechStructureRequired,
  MechMinimumHeatSinks,
  MechUnusedTonnage,
];
