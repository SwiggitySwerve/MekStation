/**
 * VAL-UNIV-016: Failed Equipment Validation Tests
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:43-45,61-63,93-94,110-112,144-145
 * - verifier/TestXMLOption.java:66-68,79-80,168-175,193-195
 * - verifier/TestEntity.java:137-163,276-283,1624-1638
 * - verifier/TestMek.java:763, TestInfantry.java:176-307
 */

import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { FailedEquipmentValidation } from '@/services/validation/rules/universal/FailedEquipmentValidation';
import { UNIVERSAL_VALIDATION_RULES } from '@/services/validation/rules/universal/UniversalValidationRules';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { Era, RulesLevel, TechBase } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IValidatableUnit,
  UnitCategory,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

function createBaseUnit(
  overrides: Partial<IValidatableUnit> = {},
): IValidatableUnit {
  return {
    id: 'test-failed-equip-unit',
    name: 'Test Mech',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    era: Era.LATE_SUCCESSION_WARS,
    weight: 50,
    cost: 1000000,
    battleValue: 1000,
    ...overrides,
  };
}

function createContext(unit: IValidatableUnit): IUnitValidationContext {
  return {
    unit,
    unitType: unit.unitType,
    unitCategory: UnitCategory.MECH,
    techBase: unit.techBase,
    options: {},
    cache: new Map(),
  };
}

describe('VAL-UNIV-016: FailedEquipmentValidation', () => {
  afterEach(() => {
    resetUnitValidationRules();
  });

  it('is registered in UNIVERSAL_VALIDATION_RULES with non-colliding ID VAL-UNIV-016', () => {
    expect(FailedEquipmentValidation.id).toBe('VAL-UNIV-016');
    expect(FailedEquipmentValidation.category).toBe(
      ValidationCategory.EQUIPMENT,
    );
    expect(FailedEquipmentValidation.priority).toBe(16);
    expect(UNIVERSAL_VALIDATION_RULES).toContain(FailedEquipmentValidation);

    const ids = UNIVERSAL_VALIDATION_RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('skips when failedEquipment is undefined or unitType is Infantry (TestInfantry.java:176-307)', () => {
    expect(
      FailedEquipmentValidation.canValidate!(createContext(createBaseUnit())),
    ).toBe(false);

    const infantryUnit = createBaseUnit({
      unitType: UnitType.INFANTRY,
      failedEquipment: ['ISUnknownProbeEquipment9999'],
    });
    expect(
      FailedEquipmentValidation.canValidate!(createContext(infantryUnit)),
    ).toBe(false);
    expect(
      FailedEquipmentValidation.validate(createContext(infantryUnit)).passed,
    ).toBe(true);
  });

  it('passes when failedEquipment is empty', () => {
    const unit = createBaseUnit({ failedEquipment: [] });
    expect(FailedEquipmentValidation.canValidate!(createContext(unit))).toBe(
      true,
    );
    const result = FailedEquipmentValidation.validate(createContext(unit));
    expect(result.passed).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('emits MegaMek-compatible ERROR diagnostics for unknown failed equipment', () => {
    const unit = createBaseUnit({
      failedEquipment: ['ISUnknownProbeEquipment9999', 'MysteryCannon'],
    });
    const result = FailedEquipmentValidation.validate(createContext(unit));
    expect(result.passed).toBe(false);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]).toMatchObject({
      ruleId: 'VAL-UNIV-016',
      severity: UnitValidationSeverity.ERROR,
      category: ValidationCategory.EQUIPMENT,
      field: 'failedEquipment',
      actual: 'ISUnknownProbeEquipment9999',
      message: 'Equipment that Failed to Load: ISUnknownProbeEquipment9999',
    });
    expect(result.errors[1]).toMatchObject({
      ruleId: 'VAL-UNIV-016',
      actual: 'MysteryCannon',
      message: 'Equipment that Failed to Load: MysteryCannon',
    });
  });

  it('ignores the 4 exact case-sensitive Mek ignore names on Mech types (UnitVerifierOptions.xml:43-45)', () => {
    const ignored = [
      'Claw (THB)',
      'CC Sensors',
      'Command Console',
      'Dual Cockpit',
    ];
    for (const unitType of [
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
    ]) {
      const unit = createBaseUnit({ unitType, failedEquipment: ignored });
      const result = FailedEquipmentValidation.validate(createContext(unit));
      expect(result.passed).toBe(true);
      expect(result.errors).toEqual([]);
    }
  });

  it('rejects case variants of Mek ignore names (TestXMLOption.java:168-175)', () => {
    const unit = createBaseUnit({
      failedEquipment: [
        'cc sensors',
        'claw (thb)',
        'command console',
        'dual cockpit',
      ],
    });
    const result = FailedEquipmentValidation.validate(createContext(unit));
    expect(result.passed).toBe(false);
    expect(result.errors.map((e) => e.actual)).toEqual([
      'cc sensors',
      'claw (thb)',
      'command console',
      'dual cockpit',
    ]);
  });

  it('does NOT ignore Mek ignore names on non-Mek unit types', () => {
    for (const unitType of [
      UnitType.VEHICLE,
      UnitType.VTOL,
      UnitType.SUPPORT_VEHICLE,
      UnitType.AEROSPACE,
      UnitType.BATTLE_ARMOR,
      UnitType.PROTOMECH,
    ]) {
      const unit = createBaseUnit({
        unitType,
        failedEquipment: ['CC Sensors'],
      });
      const result = FailedEquipmentValidation.validate(createContext(unit));
      expect(result.passed).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].message).toBe(
        'Equipment that Failed to Load: CC Sensors',
      );
    }
  });

  it('projects failedEquipment through projectMechValidation and runs via UnitValidationOrchestrator alongside armor limits', () => {
    initializeUnitValidationRules();
    const cleanState = createDefaultUnitState({
      name: 'Projection Probe',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    const cleanProjected = projectMechValidation(cleanState, {
      totalStructuralWeight: 25,
      equipmentRegistryReady: false,
      equipmentCatalog: [],
    });
    expect(cleanProjected.failedEquipment).toBeUndefined();

    const mutatedState = {
      ...cleanState,
      armorAllocation: {
        ...cleanState.armorAllocation,
        Head: 10,
      },
      failedEquipment: ['CC Sensors', 'ISUnknownProbeEquipment9999'],
    };
    const projected = projectMechValidation(mutatedState, {
      totalStructuralWeight: 25,
      equipmentRegistryReady: false,
      equipmentCatalog: [],
    });
    expect(projected.failedEquipment).toEqual([
      'CC Sensors',
      'ISUnknownProbeEquipment9999',
    ]);

    const validation = validateUnit(projected);
    expect(validation.isValid).toBe(false);
    const failedEquipErrors = validation.results
      .filter((r) => r.ruleId === 'VAL-UNIV-016')
      .flatMap((r) => r.errors);
    expect(failedEquipErrors).toHaveLength(1);
    expect(failedEquipErrors[0].message).toBe(
      'Equipment that Failed to Load: ISUnknownProbeEquipment9999',
    );
    // Existing VAL-BM-013 armor limits remain active alongside VAL-UNIV-016.
    const armorErrors = validation.results
      .filter((r) => r.ruleId === 'VAL-BM-013')
      .flatMap((r) => r.errors);
    expect(armorErrors.length).toBeGreaterThan(0);
  });
});
