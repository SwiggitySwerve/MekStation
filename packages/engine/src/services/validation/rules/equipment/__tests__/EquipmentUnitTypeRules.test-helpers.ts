/**
 * Equipment Unit Type Validation Rules Tests
 *
 * Tests for the required equipment rule.
 */

import { TechBase, RulesLevel, Era } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IValidatableUnit,
  type IUnitValidationContext,
  UnitCategory,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import {
  RequiredEquipmentCheck,
  EQUIPMENT_UNIT_TYPE_RULES,
} from '../EquipmentUnitTypeRules';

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
    it('should export all equipment unit type rules', () => {
      expect(EQUIPMENT_UNIT_TYPE_RULES).toBeDefined();
      expect(EQUIPMENT_UNIT_TYPE_RULES.length).toBe(2);
    });

    it('should contain all expected rule IDs', () => {
      const ruleIds = EQUIPMENT_UNIT_TYPE_RULES.map((r) => r.id);
      expect(ruleIds).toContain('VAL-EQUIP-UNIT-005');
    });

    it('should have correct priorities (ascending order)', () => {
      const priorities = EQUIPMENT_UNIT_TYPE_RULES.map((r) => r.priority);
      expect(priorities).toEqual([104, 105]);
    });
  });

  // ===========================================================================
  // VAL-EQUIP-UNIT-005: Required Equipment Check
  // ===========================================================================

  describe('VAL-EQUIP-UNIT-005: Required Equipment Check', () => {
    describe('validate', () => {
      it('should pass when mech has 10+ heat sinks', () => {
        const unit = createTestUnit({
          unitType: UnitType.BATTLEMECH,
          heatSinkCount: 10,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
        expect(result.warnings.length).toBe(0);
      });

      it('should warn when BattleMech has less than 10 heat sinks', () => {
        const unit = createTestUnit({
          unitType: UnitType.BATTLEMECH,
          heatSinkCount: 5,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.passed).toBe(true); // Warnings don't fail
        expect(result.warnings.length).toBe(1);
        expect(result.warnings[0].severity).toBe(
          UnitValidationSeverity.WARNING,
        );
        expect(result.warnings[0].message).toContain(
          'requires minimum 10 heat sinks',
        );
      });

      it('should warn when OmniMech has less than 10 heat sinks', () => {
        const unit = createTestUnit({
          unitType: UnitType.OMNIMECH,
          heatSinkCount: 8,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
        expect(result.warnings.length).toBe(1);
        expect(result.warnings[0].message).toContain('OmniMech');
      });

      it('should warn when IndustrialMech has less than 10 heat sinks', () => {
        const unit = createTestUnit({
          unitType: UnitType.INDUSTRIALMECH,
          heatSinkCount: 3,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
        expect(result.warnings.length).toBe(1);
        expect(result.warnings[0].message).toContain('IndustrialMech');
      });

      it('should not warn for vehicles (no heat sink requirement)', () => {
        const unit = createTestUnit({
          unitType: UnitType.VEHICLE,
          heatSinkCount: 0,
        });
        const context = createTestContext(unit, UnitCategory.VEHICLE);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
        expect(result.warnings.length).toBe(0);
      });

      it('should not warn for aerospace (no heat sink requirement in this rule)', () => {
        const unit = createTestUnit({
          unitType: UnitType.AEROSPACE,
          heatSinkCount: 0,
        });
        const context = createTestContext(unit, UnitCategory.AEROSPACE);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
        expect(result.warnings.length).toBe(0);
      });

      it('should treat undefined heatSinkCount as 0', () => {
        const unit = createTestUnit({
          unitType: UnitType.BATTLEMECH,
          heatSinkCount: undefined,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.warnings.length).toBe(1);
        expect(result.warnings[0].actual).toBe('0');
      });

      it('should include condition details in warning', () => {
        const unit = createTestUnit({
          unitType: UnitType.BATTLEMECH,
          heatSinkCount: 5,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.warnings[0].details?.condition).toContain(
          'integral heat sinks',
        );
      });

      it('should include suggestion in warning', () => {
        const unit = createTestUnit({
          unitType: UnitType.BATTLEMECH,
          heatSinkCount: 5,
        });
        const context = createTestContext(unit);
        const result = RequiredEquipmentCheck.validate(context);

        expect(result.warnings[0].suggestion).toContain('Add heat sinks');
      });
    });

    // Note: RequiredEquipmentCheck does not have a canValidate method defined,
    // so it always runs (defaults to returning true)
  });

  // ===========================================================================
  // Rule Metadata Tests
  // ===========================================================================

  describe('Rule Metadata', () => {
    it('RequiredEquipmentCheck should have correct metadata', () => {
      expect(RequiredEquipmentCheck.id).toBe('VAL-EQUIP-UNIT-005');
      expect(RequiredEquipmentCheck.name).toBe('Required Equipment Check');
      expect(RequiredEquipmentCheck.applicableUnitTypes).toBe('ALL');
      expect(RequiredEquipmentCheck.priority).toBe(104);
    });
  });
});
