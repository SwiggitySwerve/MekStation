/**
 * Kilogram-standard vs ton-standard weight diagnostic formatting tests for
 * WeightOverflowValidation.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/util/RoundWeight.java:51-52,92-96`
 *     (`NEAREST_KG`, `usesKilogramStandard`: ProtoMek, BattleArmor, small SupportVehicle `< 5 t`)
 *   - `megamek/src/megamek/common/verifier/TestEntity.java:1078-1094,2069-2078`
 *     (`correctWeight` kg formatting and `usesKgStandard`)
 *   - `megamek/src/megamek/common/units/EntityWeightClass.java:76,80-99`
 *     (`LESS_THAN_5 = Math.nextAfter(5.0, Double.NEGATIVE_INFINITY)`)
 *   - `megamek/src/megamek/common/units/FixedWingSupport.java:57,131-133`
 *     (`FixedWingSupport` overrides `isSupportVehicle() -> true`)
 *   - `megamek/src/megamek/common/verifier/TestBattleArmor.java:1038-1043,1050-1062`
 *     (BattleArmor squad `0.25 t` allowance vs design capacity)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `megameklab/src/megameklab/ui/generalUnit/StatusBar.java:182-204`
 *     (kilogram-standard readout formatting in integer `kg` at `:193-198`)
 */

import { WeightOverflowValidation } from '@/services/validation/rules/universal/WeightOverflowValidation';
import { Era, RulesLevel, TechBase } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  UnitCategory,
  type IUnitValidationContext,
} from '@/types/validation/UnitValidationInterfaces';

function makeUniversalContext(
  unitType: UnitType,
  allocatedWeight: number | undefined,
  maxWeight: number | undefined,
  extra: Record<string, unknown> = {},
): IUnitValidationContext {
  const unitCategory =
    unitType === UnitType.AEROSPACE ||
    unitType === UnitType.CONVENTIONAL_FIGHTER
      ? UnitCategory.AEROSPACE
      : unitType === UnitType.SUPPORT_VEHICLE || unitType === UnitType.VEHICLE
        ? UnitCategory.VEHICLE
        : unitType === UnitType.BATTLE_ARMOR
          ? UnitCategory.PERSONNEL
          : UnitCategory.MECH;
  return {
    unitType,
    unitCategory,
    techBase: TechBase.INNER_SPHERE,
    cache: new Map(),
    options: {},
    unit: {
      id: 'kg-diag-test',
      name: 'Kg Diag Test',
      unitType,
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.STANDARD,
      introductionYear: 3050,
      era: Era.CLAN_INVASION,
      weight: maxWeight ?? 50,
      cost: 1000,
      battleValue: 100,
      ...(allocatedWeight !== undefined ? { allocatedWeight } : {}),
      ...(maxWeight !== undefined ? { maxWeight } : {}),
      ...extra,
    },
  };
}

describe('Kilogram-standard weight diagnostics in WeightOverflowValidation', () => {
  describe('strict kg-standard families report exact kg overages without 0.0 t or erased kg fields', () => {
    it.each([
      {
        label: 'Small Support Vehicle 4.999 t + 1 kg (Hoodling)',
        unitType: UnitType.SUPPORT_VEHICLE,
        extra: { isSupportVehicle: true },
        design: 4.999,
        allocated: 5.0,
        designKg: '4,999 kg',
        allocatedKg: '5,000 kg',
        excessKg: '1 kg',
      },
      {
        label: 'Small Fixed-Wing Support 4.999 t + 1 kg (Boomerang)',
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        extra: { isFixedWingSupport: true },
        design: 4.999,
        allocated: 5.0,
        designKg: '4,999 kg',
        allocatedKg: '5,000 kg',
        excessKg: '1 kg',
      },
      {
        label: 'Small Support Vehicle 2.263 t + 1 kg (Tracked Quad)',
        unitType: UnitType.SUPPORT_VEHICLE,
        extra: { isSupportVehicle: true },
        design: 2.263,
        allocated: 2.264,
        designKg: '2,263 kg',
        allocatedKg: '2,264 kg',
        excessKg: '1 kg',
      },
      {
        label: 'Small Support Vehicle 4.054 t + 1 kg (Beast Riot Car)',
        unitType: UnitType.SUPPORT_VEHICLE,
        extra: { isSupportVehicle: true },
        design: 4.054,
        allocated: 4.055,
        designKg: '4,054 kg',
        allocatedKg: '4,055 kg',
        excessKg: '1 kg',
      },
      {
        label: 'Small Fixed-Wing Support via nativeAerospaceConstruction',
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        extra: {
          nativeAerospaceConstruction: { unitType: 'FixedWingSupport' },
        },
        design: 4.999,
        allocated: 5.0,
        designKg: '4,999 kg',
        allocatedKg: '5,000 kg',
        excessKg: '1 kg',
      },
      {
        label: 'ProtoMech 2 t + 1 kg',
        unitType: UnitType.PROTOMECH,
        extra: {},
        design: 2,
        allocated: 2.001,
        designKg: '2,000 kg',
        allocatedKg: '2,001 kg',
        excessKg: '1 kg',
      },
    ])(
      'formats exact kg overage for $label',
      ({
        unitType,
        extra,
        design,
        allocated,
        designKg,
        allocatedKg,
        excessKg,
      }) => {
        const univ = WeightOverflowValidation.validate(
          makeUniversalContext(unitType, allocated, design, extra),
        );
        expect(univ.passed).toBe(false);
        expect(univ.errors).toHaveLength(1);
        expect(univ.errors[0].message).toBe(
          `Unit exceeds maximum mass by ${excessKg} (${allocatedKg}/${designKg})`,
        );
        expect(univ.errors[0].expected).toBe(`<= ${designKg}`);
        expect(univ.errors[0].actual).toBe(allocatedKg);
        expect(univ.errors[0].message).not.toContain('0.0 tons');
      },
    );
  });

  describe('Battle Armor squad allowance vs design facts in kg diagnostics', () => {
    it('passes within the 250 kg squad allowance and reports both squad limit and design facts on +1 kg overage', () => {
      expect(
        WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLE_ARMOR, 4.25, 4),
        ).passed,
      ).toBe(true);

      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLE_ARMOR, 4.251, 4),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors).toHaveLength(1);
      expect(univ.errors[0].message).toBe(
        'Unit exceeds maximum mass limit of 4,250 kg by 1 kg (4,251 kg/4,000 kg design, 251 kg over design)',
      );
      expect(univ.errors[0].expected).toBe('<= 4,250 kg');
      expect(univ.errors[0].actual).toBe('4,251 kg');
      expect(univ.errors[0].suggestion).toBe(
        'Remove at least 1 kg to meet the 4,250 kg limit (251 kg to reach 4,000 kg design)',
      );
    });
  });

  describe('raw malformed diagnostics and valid-capacity kg expected limit', () => {
    it('preserves raw negative/non-finite messages while keeping kg expected limit when capacity is valid', () => {
      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.SUPPORT_VEHICLE, -0.001, 4.999, {
          isSupportVehicle: true,
        }),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors).toHaveLength(1);
      expect(univ.errors[0].field).toBe('allocatedWeight');
      expect(univ.errors[0].message).toBe(
        'Allocated weight (-0.001 tons) cannot be negative',
      );
      expect(univ.errors[0].actual).toBe('-0.001 tons');
      expect(univ.errors[0].expected).toBe('<= 4,999 kg');

      const baNanUsed = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLE_ARMOR, Number.NaN, 4),
      );
      expect(baNanUsed.passed).toBe(false);
      expect(baNanUsed.errors[0].field).toBe('allocatedWeight');
      expect(baNanUsed.errors[0].message).toBe(
        'Allocated weight is unavailable',
      );
      expect(baNanUsed.errors[0].expected).toBe('<= 4,250 kg');
    });
  });

  describe('ton-standard controls remain unchanged (5 t+ support vehicles, BattleMechs, Aerospace)', () => {
    it('keeps 5 t Support Vehicle on 0.01 t ton-standard rules and text', () => {
      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.SUPPORT_VEHICLE, 5.005, 5, {
          isSupportVehicle: true,
        }),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors[0].message).toBe(
        'Unit exceeds maximum tonnage by 0.01 tons (5.01/5 tons)',
      );
      expect(univ.errors[0].expected).toBe('<= 5 tons');
      expect(univ.errors[0].actual).toBe('5.01 tons');
    });

    it('preserves exact ton-standard wording for BattleMech and Aerospace controls', () => {
      const aeroUniv = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.AEROSPACE, 50.3, 50),
      );
      expect(aeroUniv.passed).toBe(false);
      expect(aeroUniv.errors[0].message).toBe(
        'Unit exceeds maximum tonnage limit of 50.25 tons by 0.05 tons (50.3/50 tons design, 0.3 tons over design)',
      );
      expect(aeroUniv.errors[0].expected).toBe('<= 50.25 tons');
      expect(aeroUniv.errors[0].actual).toBe('50.3 tons');
    });
  });
});
