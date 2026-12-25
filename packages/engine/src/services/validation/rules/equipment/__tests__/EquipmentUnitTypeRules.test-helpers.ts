/**
 * Equipment Unit Type Validation Rules Tests
 *
 * Tests for the incompatible equipment and required equipment rules.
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

import {
  type IValidatableEquipmentItem,
  IncompatibleEquipmentCheck,
  RequiredEquipmentCheck,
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
      expect(EQUIPMENT_UNIT_TYPE_RULES.length).toBe(3);
    });

    it('should contain all expected rule IDs', () => {
      const ruleIds = EQUIPMENT_UNIT_TYPE_RULES.map((r) => r.id);
      expect(ruleIds).toContain('VAL-EQUIP-UNIT-004');
      expect(ruleIds).toContain('VAL-EQUIP-UNIT-005');
    });

    it('should have correct priorities (ascending order)', () => {
      const priorities = EQUIPMENT_UNIT_TYPE_RULES.map((r) => r.priority);
      expect(priorities).toEqual([103, 104, 105]);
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
    it('IncompatibleEquipmentCheck should have correct metadata', () => {
      expect(IncompatibleEquipmentCheck.id).toBe('VAL-EQUIP-UNIT-004');
      expect(IncompatibleEquipmentCheck.name).toBe(
        'Incompatible Equipment Check',
      );
      expect(IncompatibleEquipmentCheck.applicableUnitTypes).toBe('ALL');
      expect(IncompatibleEquipmentCheck.priority).toBe(103);
    });

    it('RequiredEquipmentCheck should have correct metadata', () => {
      expect(RequiredEquipmentCheck.id).toBe('VAL-EQUIP-UNIT-005');
      expect(RequiredEquipmentCheck.name).toBe('Required Equipment Check');
      expect(RequiredEquipmentCheck.applicableUnitTypes).toBe('ALL');
      expect(RequiredEquipmentCheck.priority).toBe(104);
    });
  });
});
