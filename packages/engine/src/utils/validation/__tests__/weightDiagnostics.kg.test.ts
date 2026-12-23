/**
 * Kilogram-standard vs ton-standard weight diagnostic formatting tests across
 * TotalWeightRule, WeightRoundingRule, WeightOverflowValidation, and
 * checkWeightConsistency.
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
import { IntegrityIssueCodes } from '@/types/unit/DataIntegrity';
import {
  ValidationSeverity,
  type IValidationContext,
} from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  UnitCategory,
  type IUnitValidationContext,
} from '@/types/validation/UnitValidationInterfaces';
import { checkWeightConsistency } from '@/utils/serialization/DataIntegrityValidator';
import {
  TotalWeightRule,
  WeightRoundingRule,
} from '@/utils/validation/rules/StandardValidationRules.weight';

function makeStandardContext(
  unit: Record<string, unknown>,
): IValidationContext {
  return {
    unit,
    options: {},
    cache: new Map(),
  };
}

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

describe('Kilogram-standard weight diagnostics across general validators', () => {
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
      'formats exact kg overage for $label across all three validators',
      ({
        unitType,
        extra,
        design,
        allocated,
        designKg,
        allocatedKg,
        excessKg,
      }) => {
        const std = TotalWeightRule.validate(
          makeStandardContext({
            unitType,
            tonnage: design,
            totalWeight: allocated,
            ...extra,
          }),
        );
        expect(std.passed).toBe(false);
        expect(std.errors).toHaveLength(1);
        expect(std.errors[0].message).toBe(
          `Total weight (${allocatedKg}) exceeds mass (${designKg})`,
        );
        expect(std.errors[0].expected).toBe(`<= ${designKg}`);
        expect(std.errors[0].actual).toBe(allocatedKg);
        expect(std.errors[0].suggestion).toBe(
          `Remove ${excessKg} of equipment`,
        );
        expect(std.errors[0].suggestion).not.toContain('0.0');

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

        const integrity = checkWeightConsistency({
          unitType,
          tonnage: design,
          totalWeight: allocated,
          ...extra,
        });
        expect(integrity).toHaveLength(1);
        expect(integrity[0].code).toBe(IntegrityIssueCodes.WEIGHT_MISMATCH);
        expect(integrity[0].message).toBe(
          `Total weight (${allocatedKg}) exceeds mass (${designKg})`,
        );
        expect(integrity[0].expected).toBe(`<= ${designKg}`);
        expect(integrity[0].actual).toBe(allocatedKg);
      },
    );
  });

  describe('Battle Armor squad allowance vs design facts in kg diagnostics', () => {
    it('passes within the 250 kg squad allowance and reports both squad limit and design facts on +1 kg overage', () => {
      // Exact 4,250 kg on 4,000 kg squad (+250 kg allowance) passes
      expect(
        TotalWeightRule.validate(
          makeStandardContext({
            unitType: UnitType.BATTLE_ARMOR,
            tonnage: 4,
            totalWeight: 4.25,
          }),
        ).passed,
      ).toBe(true);
      expect(
        WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLE_ARMOR, 4.25, 4),
        ).passed,
      ).toBe(true);
      expect(
        checkWeightConsistency({
          unitType: UnitType.BATTLE_ARMOR,
          tonnage: 4,
          totalWeight: 4.25,
        }),
      ).toEqual([]);

      // +1 kg past squad allowance: 4,251 kg vs 4,250 kg limit (4,000 kg design, 251 kg over design)
      const std = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.BATTLE_ARMOR,
          tonnage: 4,
          totalWeight: 4.251,
        }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors).toHaveLength(1);
      expect(std.errors[0].message).toBe(
        'Total weight (4,251 kg) exceeds mass limit (4,250 kg; 4,000 kg design)',
      );
      expect(std.errors[0].expected).toBe('<= 4,250 kg');
      expect(std.errors[0].actual).toBe('4,251 kg');
      expect(std.errors[0].suggestion).toBe(
        'Remove at least 1 kg of equipment to meet the 4,250 kg limit (251 kg to reach 4,000 kg design)',
      );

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

      const integrity = checkWeightConsistency({
        unitType: UnitType.BATTLE_ARMOR,
        tonnage: 4,
        totalWeight: 4.251,
      });
      expect(integrity).toHaveLength(1);
      expect(integrity[0].message).toBe(
        'Total weight (4,251 kg) exceeds mass limit (4,250 kg; 4,000 kg design, 1 kg over limit / 251 kg over design)',
      );
      expect(integrity[0].expected).toBe('<= 4,250 kg');
      expect(integrity[0].actual).toBe('4,251 kg');
    });
  });

  describe('low-remaining warnings for kg-standard units', () => {
    it('formats sub-hundredth remaining capacity in kg instead of 0.00 tons', () => {
      const smallSv = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.SUPPORT_VEHICLE,
          isSupportVehicle: true,
          tonnage: 4.999,
          totalWeight: 4.995,
        }),
      );
      expect(smallSv.passed).toBe(true);
      expect(smallSv.warnings).toHaveLength(1);
      expect(smallSv.warnings[0].message).toBe('Only 4 kg remaining');

      const proto = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.PROTOMECH,
          tonnage: 2,
          totalWeight: 1.999,
        }),
      );
      expect(proto.passed).toBe(true);
      expect(proto.warnings).toHaveLength(1);
      expect(proto.warnings[0].message).toBe('Only 1 kg remaining');
    });
  });

  describe('raw malformed diagnostics and valid-capacity kg expected limit', () => {
    it('preserves raw negative/non-finite messages while keeping kg expected limit when capacity is valid', () => {
      const std = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.SUPPORT_VEHICLE,
          isSupportVehicle: true,
          tonnage: 4.999,
          totalWeight: -0.001,
        }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors).toHaveLength(1);
      expect(std.errors[0].path).toBe('totalWeight');
      expect(std.errors[0].message).toBe(
        'Total weight (-0.001t) cannot be negative',
      );
      expect(std.errors[0].actual).toBe('-0.001');
      expect(std.errors[0].expected).toBe('<= 4,999 kg');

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

      const integrity = checkWeightConsistency({
        unitType: UnitType.SUPPORT_VEHICLE,
        isSupportVehicle: true,
        tonnage: 4.999,
        totalWeight: -0.001,
      });
      expect(integrity).toHaveLength(1);
      expect(integrity[0].path).toBe('totalWeight');
      expect(integrity[0].message).toBe(
        'Total weight (-0.001t) cannot be negative',
      );
      expect(integrity[0].actual).toBe('-0.001');
      expect(integrity[0].expected).toBe('<= 4,999 kg');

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

    it('preserves raw malformed non-positive capacity diagnostics on kg-standard families', () => {
      const std = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.PROTOMECH,
          tonnage: 0,
          totalWeight: 1,
        }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors[0].path).toBe('tonnage');
      expect(std.errors[0].message).toBe(
        'Tonnage (0t) must be a positive finite number',
      );
      expect(std.errors[0].actual).toBe('0');

      const rounding = WeightRoundingRule.validate(
        makeStandardContext({
          unitType: UnitType.PROTOMECH,
          tonnage: 2,
          totalWeight: Number.NaN,
        }),
      );
      expect(rounding.passed).toBe(false);
      expect(rounding.errors[0].severity).toBe(ValidationSeverity.ERROR);
      expect(rounding.errors[0].message).toMatch(/unavailable/i);
      expect(rounding.errors[0].expected).toBe(
        'non-negative finite weight (1 kg precision)',
      );
    });
  });

  describe('ton-standard controls remain unchanged (5 t+ support vehicles, BattleMechs, Aerospace)', () => {
    it('keeps 5 t Support Vehicle on 0.01 t ton-standard rules and text', () => {
      expect(
        TotalWeightRule.validate(
          makeStandardContext({
            unitType: UnitType.SUPPORT_VEHICLE,
            isSupportVehicle: true,
            tonnage: 5,
            totalWeight: 5.004,
          }),
        ).passed,
      ).toBe(true);

      const std = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.SUPPORT_VEHICLE,
          isSupportVehicle: true,
          tonnage: 5,
          totalWeight: 5.005,
        }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors[0].message).toBe(
        'Total weight (5.01t) exceeds tonnage (5t)',
      );
      expect(std.errors[0].expected).toBe('<= 5');
      expect(std.errors[0].actual).toBe('5.01');
      expect(std.errors[0].suggestion).toBe('Remove 0.01 tons of equipment');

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

      const integrity = checkWeightConsistency({
        unitType: UnitType.SUPPORT_VEHICLE,
        isSupportVehicle: true,
        tonnage: 5,
        totalWeight: 5.005,
      });
      expect(integrity).toHaveLength(1);
      expect(integrity[0].message).toBe(
        'Total weight (5.01t) exceeds tonnage (5t)',
      );
      expect(integrity[0].expected).toBe('<= 5');
      expect(integrity[0].actual).toBe('5.01');
    });

    it('preserves exact ton-standard wording for BattleMech and Aerospace controls', () => {
      const mechWarn = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.BATTLEMECH,
          tonnage: 50,
          totalWeight: 49.804,
        }),
      );
      expect(mechWarn.passed).toBe(true);
      expect(mechWarn.warnings[0].message).toBe('Only 0.20 tons remaining');

      const aeroUniv = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.AEROSPACE, 50.3, 50),
      );
      expect(aeroUniv.passed).toBe(false);
      expect(aeroUniv.errors[0].message).toBe(
        'Unit exceeds maximum tonnage limit of 50.25 tons by 0.05 tons (50.3/50 tons design, 0.3 tons over design)',
      );
      expect(aeroUniv.errors[0].expected).toBe('<= 50.25 tons');
      expect(aeroUniv.errors[0].actual).toBe('50.3 tons');

      const mechRounding = WeightRoundingRule.validate(
        makeStandardContext({
          unitType: UnitType.BATTLEMECH,
          tonnage: 50,
          totalWeight: Number.NaN,
        }),
      );
      expect(mechRounding.passed).toBe(false);
      expect(mechRounding.errors[0].expected).toBe(
        'non-negative finite weight (0.01 t precision)',
      );

      // Non-support Vehicle under 5 t stays on ton-standard 0.01 t diagnostics
      const smallCombatVehicle = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.VEHICLE,
          tonnage: 4.999,
          totalWeight: 5.01,
        }),
      );
      expect(smallCombatVehicle.passed).toBe(false);
      expect(smallCombatVehicle.errors[0].message).toBe(
        'Total weight (5.01t) exceeds tonnage (5t)',
      );
      expect(smallCombatVehicle.errors[0].expected).toBe('<= 5');
      expect(smallCombatVehicle.errors[0].actual).toBe('5.01');
    });
  });
});
