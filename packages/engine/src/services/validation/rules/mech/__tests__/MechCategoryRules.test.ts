import {
  MechEngineRequired,
  MechGyroRequired,
  MechCockpitRequired,
  MechStructureRequired,
  MechMinimumHeatSinks,
  MechUnusedTonnage,
} from '@/services/validation/rules/mech/MechCategoryRules';
import { TechBase, RulesLevel, Era } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IUnitValidationContext,
  UnitCategory,
  type IValidatableUnit,
} from '@/types/validation/UnitValidationInterfaces';

describe('MechCategoryRules', () => {
  const createBaseUnit = (
    overrides: Partial<IValidatableUnit> = {},
  ): IValidatableUnit => ({
    id: 'test-unit',
    name: 'Test Unit',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    era: Era.LATE_SUCCESSION_WARS,
    weight: 50,
    cost: 1000000,
    battleValue: 1000,
    engineType: 'Fusion 250',
    gyroType: 'Standard',
    cockpitType: 'Standard',
    internalStructureType: 'Standard',
    heatSinkCount: 10,
    ...overrides,
  });

  const createContext = (unit: IValidatableUnit): IUnitValidationContext => ({
    unit,
    unitType: unit.unitType,
    unitCategory: UnitCategory.MECH,
    techBase: unit.techBase,
    options: {},
    cache: new Map(),
  });

  describe('VAL-MECH-001: Engine Required', () => {
    it('should pass if engine is present', () => {
      const result = MechEngineRequired.validate(
        createContext(createBaseUnit()),
      );
      expect(result.passed).toBe(true);
    });

    it('should fail if engine is missing', () => {
      const unit = createBaseUnit({ engineType: undefined });
      const result = MechEngineRequired.validate(createContext(unit));
      expect(result.passed).toBe(false);
      expect(result.errors[0].message).toContain('Engine required');
    });
  });

  describe('VAL-MECH-002: Gyro Required', () => {
    it('should pass if gyro is present', () => {
      const result = MechGyroRequired.validate(createContext(createBaseUnit()));
      expect(result.passed).toBe(true);
    });

    it('should fail if gyro is missing', () => {
      const unit = createBaseUnit({ gyroType: undefined });
      const result = MechGyroRequired.validate(createContext(unit));
      expect(result.passed).toBe(false);
      expect(result.errors[0].message).toContain('Gyro required');
    });

    it('should skip validation for ProtoMechs', () => {
      expect(MechGyroRequired.applicableUnitTypes).toEqual([
        UnitType.BATTLEMECH,
        UnitType.OMNIMECH,
        UnitType.INDUSTRIALMECH,
      ]);
    });
  });

  describe('VAL-MECH-003: Cockpit Required', () => {
    it('should pass if cockpit is present', () => {
      const result = MechCockpitRequired.validate(
        createContext(createBaseUnit()),
      );
      expect(result.passed).toBe(true);
    });

    it('should fail if cockpit is missing', () => {
      const unit = createBaseUnit({ cockpitType: undefined });
      const result = MechCockpitRequired.validate(createContext(unit));
      expect(result.passed).toBe(false);
      expect(result.errors[0].message).toContain('Cockpit required');
    });
  });

  describe('VAL-MECH-004: Internal Structure Required', () => {
    it('should pass if structure is present', () => {
      const result = MechStructureRequired.validate(
        createContext(createBaseUnit()),
      );
      expect(result.passed).toBe(true);
    });

    it('should fail if structure is missing', () => {
      const unit = createBaseUnit({ internalStructureType: undefined });
      const result = MechStructureRequired.validate(createContext(unit));
      expect(result.passed).toBe(false);
      expect(result.errors[0].message).toContain('Internal structure required');
    });
  });

  describe('VAL-MECH-005: Minimum Heat Sinks', () => {
    it('should pass if count is 10 or more', () => {
      const result = MechMinimumHeatSinks.validate(
        createContext(createBaseUnit({ heatSinkCount: 10 })),
      );
      expect(result.warnings.length).toBe(0);
    });

    it('should issue warning if count is less than 10', () => {
      const result = MechMinimumHeatSinks.validate(
        createContext(createBaseUnit({ heatSinkCount: 9 })),
      );
      expect(result.warnings.length).toBe(1);
      expect(result.warnings[0].message).toContain('at least 10 heat sinks');
    });

    // MegaMek 48fcb2f64 TestMek.java:749-755 with Engine.java:480-494.
    it.each([
      ['Fission', 4, 5],
      ['Fuel Cell', 0, 1],
    ])('requires the %s weight-free count', (engineType, short, minimum) => {
      const warn = MechMinimumHeatSinks.validate(
        createContext(createBaseUnit({ engineType, heatSinkCount: short })),
      );
      expect(warn.warnings[0].message).toContain(
        `at least ${minimum} heat sinks`,
      );
      const ok = MechMinimumHeatSinks.validate(
        createContext(createBaseUnit({ engineType, heatSinkCount: minimum })),
      );
      expect(ok.warnings).toEqual([]);
    });

    it('places no minimum on an ICE engine', () => {
      const result = MechMinimumHeatSinks.validate(
        createContext(createBaseUnit({ engineType: 'ICE', heatSinkCount: 0 })),
      );
      expect(result.warnings).toEqual([]);
    });

    // MegaMek 48fcb2f64 TestMek.java:749 applies to every Mek.
    it('applies to IndustrialMechs too', () => {
      const unit = createBaseUnit({
        unitType: UnitType.INDUSTRIALMECH,
        heatSinkCount: 5,
      });
      const context = createContext(unit);
      expect(MechMinimumHeatSinks.canValidate?.(context)).toBe(true);
      expect(MechMinimumHeatSinks.validate(context).warnings).toHaveLength(1);
    });
  });

  // MegaMek 48fcb2f64 TestEntity.java:1078-1094 has the check, switched off.
  describe('VAL-MECH-006: Unused Tonnage', () => {
    const validate = (overrides: Partial<IValidatableUnit>) =>
      MechUnusedTonnage.validate(createContext(createBaseUnit(overrides)));

    it('warns about half a ton without failing the unit', () => {
      const result = validate({ allocatedWeight: 49.5, maxWeight: 50 });
      expect(result.passed).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings.map(({ message }) => message)).toEqual([
        'Unit is under its tonnage by 0.5 tons (49.5/50 tons)',
      ]);
    });

    it.each([
      ['uses all of its tonnage', 50],
      ['only misses it by binary rounding', 50 - 1e-9],
      ['is overweight', 50.5],
      ['has no known weight', undefined],
      ['has a broken weight', Number.NaN],
    ])('stays quiet when the unit %s', (_case, allocatedWeight) => {
      expect(validate({ allocatedWeight, maxWeight: 50 }).warnings).toEqual([]);
    });
  });
});
