/**
 * Equipment Unit Type Validation Rules Tests
 *
 * Tests for the equipment rules and the heat sink minimum.
 */

import { TechBase, RulesLevel, Era } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IValidatableUnit,
  type IUnitValidationContext,
  UnitCategory,
} from '@/types/validation/UnitValidationInterfaces';

import { MECH_CATEGORY_RULES } from '../../mech/MechCategoryRules';
import { EQUIPMENT_UNIT_TYPE_RULES } from '../EquipmentUnitTypeRules';

// =============================================================================
// Test Helpers
// =============================================================================

interface IEquipmentTestUnit extends IValidatableUnit {
  heatSinkCount?: number;
}

function createTestUnit(
  overrides: Partial<IEquipmentTestUnit> = {},
): IEquipmentTestUnit {
  return {
    id: 'test-unit-1',
    name: 'Test Unit',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    era: Era.LATE_SUCCESSION_WARS,
    weight: 50,
    cost: 5000000,
    battleValue: 1200,
    ...overrides,
  };
}

function createTestContext(
  unit: IValidatableUnit,
  unitCategory: UnitCategory = UnitCategory.MECH,
): IUnitValidationContext {
  return {
    unit,
    unitType: unit.unitType,
    unitCategory,
    techBase: unit.techBase,
    options: {},
    cache: new Map(),
  };
}

// =============================================================================
// EQUIPMENT_UNIT_TYPE_RULES Export Tests
// =============================================================================

describe('Equipment Unit Type Rules', () => {
  describe('EQUIPMENT_UNIT_TYPE_RULES export', () => {
    it('holds the ammunition rule alone', () => {
      expect(EQUIPMENT_UNIT_TYPE_RULES.map((r) => r.id)).toEqual([
        'VAL-EQUIP-AMMO-001',
      ]);
    });
  });

  describe('heat sink minimum', () => {
    // MegaMek 48fcb2f64 TestMek.java:749: every Mek needs the sinks its engine
    // carries weight-free (Engine.java:480-494).
    it.each([
      [UnitType.BATTLEMECH, 'Standard Fusion', 8, 1],
      [UnitType.OMNIMECH, 'Standard Fusion', 8, 1],
      [UnitType.INDUSTRIALMECH, 'Standard Fusion', 8, 1],
      [UnitType.BATTLEMECH, 'ICE', 0, 0],
      [UnitType.INDUSTRIALMECH, 'ICE', 0, 0],
    ])(
      'warns a %s with a %s engine and %i sinks %i time(s)',
      (unitType, engineType, heatSinkCount, times) => {
        const context = createTestContext(
          createTestUnit({
            unitType,
            engineType,
            heatSinkCount,
          } as Partial<IEquipmentTestUnit>),
        );
        const warnings = [...EQUIPMENT_UNIT_TYPE_RULES, ...MECH_CATEGORY_RULES]
          .filter((rule) => rule.canValidate?.(context) ?? true)
          .flatMap((rule) => rule.validate(context).warnings)
          .filter((warning) => warning.field === 'heatSinkCount');

        expect(warnings).toHaveLength(times);
      },
    );
  });
});
