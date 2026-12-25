/**
 * Equipment Unit Type Validation Rules Tests
 *
 * Tests for the equipment rules and the heat sink minimum.
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBase, RulesLevel, Era } from '@/types/enums';
import { EquipmentBehaviorFlag } from '@/types/enums/EquipmentFlag';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IValidatableUnit,
  type IUnitValidationContext,
  UnitCategory,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import { MECH_CATEGORY_RULES } from '../../mech/MechCategoryRules';
import {
  type IValidatableEquipmentItem,
  IncompatibleEquipmentCheck,
  EQUIPMENT_UNIT_TYPE_RULES,
} from '../EquipmentUnitTypeRules';

// =============================================================================
// Test Helpers
// =============================================================================

interface IEquipmentTestUnit extends IValidatableUnit {
  equipment?: readonly IValidatableEquipmentItem[];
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

function createEquipmentItem(
  overrides: Partial<IValidatableEquipmentItem> = {},
): IValidatableEquipmentItem {
  return {
    id: 'equip-1',
    equipmentId: 'test-equipment',
    name: 'Test Equipment',
    location: MechLocation.CENTER_TORSO,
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
      expect(ruleIds).toContain('VAL-EQUIP-UNIT-004');
    });

    it('should have correct priorities (ascending order)', () => {
      const priorities = EQUIPMENT_UNIT_TYPE_RULES.map((r) => r.priority);
      expect(priorities).toEqual([103, 105]);
    });
  });

  // ===========================================================================
  // VAL-EQUIP-UNIT-004: Incompatible Equipment Check
  // ===========================================================================

  describe('VAL-EQUIP-UNIT-004: Incompatible Equipment Check', () => {
    describe('canValidate', () => {
      it('should return true when unit has more than one equipment', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({ id: 'equip-1' }),
            createEquipmentItem({ id: 'equip-2' }),
          ],
        });
        const context = createTestContext(unit);
        expect(IncompatibleEquipmentCheck.canValidate!(context)).toBe(true);
      });

      it('should return false when unit has only one equipment', () => {
        const unit = createTestUnit({
          equipment: [createEquipmentItem()],
        });
        const context = createTestContext(unit);
        expect(IncompatibleEquipmentCheck.canValidate!(context)).toBe(false);
      });

      it('should return false when unit has no equipment', () => {
        const unit = createTestUnit({ equipment: undefined });
        const context = createTestContext(unit);
        expect(IncompatibleEquipmentCheck.canValidate!(context)).toBe(false);
      });
    });

    describe('validate', () => {
      it('should pass when no incompatible equipment present', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'equip-1',
              name: 'Heat Sink',
              flags: [EquipmentBehaviorFlag.HeatSink],
            }),
            createEquipmentItem({
              id: 'equip-2',
              name: 'Jump Jet',
              flags: [EquipmentBehaviorFlag.JumpJet],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
        expect(result.errors.length).toBe(0);
      });

      it('should fail when MASC and TSM are both present', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'masc-1',
              name: 'MASC',
              flags: [EquipmentBehaviorFlag.Masc],
            }),
            createEquipmentItem({
              id: 'tsm-1',
              name: 'Triple Strength Myomer',
              flags: [EquipmentBehaviorFlag.Tsm],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(false);
        expect(result.errors.length).toBe(1);
        expect(result.errors[0].message).toContain(
          'MASC cannot be combined with Triple Strength Myomer',
        );
      });

      it('should fail when MASC and Industrial TSM are both present', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'masc-1',
              name: 'MASC',
              flags: [EquipmentBehaviorFlag.Masc],
            }),
            createEquipmentItem({
              id: 'itsm-1',
              name: 'Industrial TSM',
              flags: [EquipmentBehaviorFlag.IndustrialTsm],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(false);
        expect(result.errors.length).toBe(1);
      });

      it('should fail when TSM and Industrial TSM are both present', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'tsm-1',
              name: 'TSM',
              flags: [EquipmentBehaviorFlag.Tsm],
            }),
            createEquipmentItem({
              id: 'itsm-1',
              name: 'Industrial TSM',
              flags: [EquipmentBehaviorFlag.IndustrialTsm],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(false);
        expect(result.errors.length).toBe(1);
        expect(result.errors[0].message).toContain(
          'Standard TSM cannot be combined with Industrial TSM',
        );
      });

      it('should fail when C3 Slave and C3 Improved are both present', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'c3s-1',
              name: 'C3 Slave',
              flags: [EquipmentBehaviorFlag.C3s],
            }),
            createEquipmentItem({
              id: 'c3i-1',
              name: 'C3 Improved',
              flags: [EquipmentBehaviorFlag.C3i],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(false);
        expect(result.errors.length).toBe(1);
        expect(result.errors[0].message).toContain(
          'C3 Slave cannot be combined with C3 Improved',
        );
      });

      it('should return passing result when equipment is undefined', () => {
        const unit = createTestUnit({ equipment: undefined });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
      });

      it('should return passing result when only one equipment present', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              flags: [EquipmentBehaviorFlag.Masc],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(true);
      });

      it('should detect incompatibility via equipment ID as well as flags', () => {
        // If an equipment ID matches the incompatibility source
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'equip-1',
              equipmentId: EquipmentBehaviorFlag.Masc,
              name: 'MASC by ID',
            }),
            createEquipmentItem({
              id: 'equip-2',
              name: 'TSM by Flag',
              flags: [EquipmentBehaviorFlag.Tsm],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.passed).toBe(false);
        expect(result.errors.length).toBe(1);
      });

      it('should include suggestion with equipment names in error', () => {
        const unit = createTestUnit({
          equipment: [
            createEquipmentItem({
              id: 'masc-1',
              name: 'My MASC',
              flags: [EquipmentBehaviorFlag.Masc],
            }),
            createEquipmentItem({
              id: 'tsm-1',
              name: 'My TSM',
              flags: [EquipmentBehaviorFlag.Tsm],
            }),
          ],
        });
        const context = createTestContext(unit);
        const result = IncompatibleEquipmentCheck.validate(context);

        expect(result.errors[0].suggestion).toContain('My MASC');
        expect(result.errors[0].suggestion).toContain('My TSM');
      });
    });
  });

  // ===========================================================================
  // Rule Metadata Tests
  // ===========================================================================

  describe('Rule Metadata', () => {
    it('IncompatibleEquipmentCheck should have correct metadata', () => {
      expect(IncompatibleEquipmentCheck.id).toBe('VAL-EQUIP-UNIT-004');
      expect(IncompatibleEquipmentCheck.name).toBe(
        'Incompatible Equipment Check',
      );
      expect(IncompatibleEquipmentCheck.applicableUnitTypes).toBe('ALL');
      expect(IncompatibleEquipmentCheck.priority).toBe(103);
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
