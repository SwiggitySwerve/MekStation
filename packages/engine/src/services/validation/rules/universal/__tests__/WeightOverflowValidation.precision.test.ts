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

function makeUniversalContext(
  unitType: UnitType,
  allocatedWeight: number | undefined,
  maxWeight: number | undefined,
): IUnitValidationContext {
  return {
    unitType,
    unitCategory:
      unitType === UnitType.AEROSPACE
        ? UnitCategory.AEROSPACE
        : UnitCategory.MECH,
    techBase: TechBase.INNER_SPHERE,
    cache: new Map(),
    options: {},
    unit: {
      id: 'diag-test',
      name: 'Diag Test',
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
    },
  };
}

function makeStandardContext(
  unit: Record<string, unknown>,
): IValidationContext {
  return {
    unit,
    options: {},
    cache: new Map(),
  };
}

describe('Issue 7.3: honest unavailable-weight diagnostics, design vs family excess, and formatting', () => {
  describe('non-finite weights emit honest unavailable errors instead of em-dash overage copy', () => {
    it.each([
      ['NaN allocated', Number.NaN, 50],
      ['NaN max', 50, Number.NaN],
      ['Infinity allocated', Number.POSITIVE_INFINITY, 50],
      ['Infinity max', 50, Number.POSITIVE_INFINITY],
      ['MAX_VALUE allocated', Number.MAX_VALUE, 50],
    ])(
      'rejects %s honestly across WeightOverflowValidation, TotalWeightRule, and DataIntegrityValidator',
      (_label, allocated, tonnage) => {
        const univ = WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLEMECH, allocated, tonnage),
        );
        expect(univ.passed).toBe(false);
        expect(univ.errors).toHaveLength(1);
        expect(univ.errors[0].message).toMatch(/unavailable/i);
        expect(univ.errors[0].message).not.toContain('exceeds maximum tonnage');
        expect(univ.errors[0].message).not.toContain('by — tons');

        const std = TotalWeightRule.validate(
          makeStandardContext({
            unitType: UnitType.BATTLEMECH,
            tonnage,
            totalWeight: allocated,
          }),
        );
        expect(std.passed).toBe(false);
        expect(std.errors).toHaveLength(1);
        expect(std.errors[0].message).toMatch(/unavailable/i);
        expect(std.errors[0].message).not.toContain('exceeds tonnage');
        expect(std.errors[0].suggestion).not.toContain('Remove —');

        const integrity = checkWeightConsistency({
          unitType: UnitType.BATTLEMECH,
          tonnage,
          totalWeight: allocated,
        });
        expect(integrity).toHaveLength(1);
        expect(integrity[0].code).toBe(IntegrityIssueCodes.WEIGHT_MISMATCH);
        expect(integrity[0].message).toMatch(/unavailable/i);
        expect(integrity[0].message).not.toContain('exceeds tonnage');
        expect(integrity[0].actual).not.toBe('—');
      },
    );

    it('rejects non-finite totalWeight in WeightRoundingRule instead of failing open', () => {
      const result = WeightRoundingRule.validate(
        makeStandardContext({ totalWeight: Number.NaN }),
      );
      expect(result.passed).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].severity).toBe(ValidationSeverity.ERROR);
      expect(result.errors[0].message).toMatch(/unavailable/i);
    });
  });

  describe('sparse save compatibility vs explicit NaN detection', () => {
    it('keeps sparse records with genuinely omitted fields valid while flagging present NaN fields', () => {
      // Sparse save: totalWeight omitted
      expect(checkWeightConsistency({ tonnage: 50 })).toEqual([]);
      expect(
        TotalWeightRule.validate(makeStandardContext({ tonnage: 50 })).passed,
      ).toBe(true);
      expect(WeightRoundingRule.validate(makeStandardContext({})).passed).toBe(
        true,
      );
      expect(
        WeightOverflowValidation.canValidate!(
          makeUniversalContext(UnitType.BATTLEMECH, undefined, 50),
        ),
      ).toBe(false);

      // Present NaN field even when sibling field is omitted must be detected
      const nanTonnageOnly = checkWeightConsistency({ tonnage: Number.NaN });
      expect(nanTonnageOnly).toHaveLength(1);
      expect(nanTonnageOnly[0].message).toMatch(/unavailable/i);

      const nanTotalOnly = checkWeightConsistency({ totalWeight: Number.NaN });
      expect(nanTotalOnly).toHaveLength(1);
      expect(nanTotalOnly[0].message).toMatch(/unavailable/i);

      expect(
        TotalWeightRule.validate(
          makeStandardContext({ totalWeight: Number.NaN }),
        ).passed,
      ).toBe(false);
      expect(
        WeightOverflowValidation.canValidate!(
          makeUniversalContext(UnitType.BATTLEMECH, Number.NaN, undefined),
        ),
      ).toBe(true);
      expect(
        WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLEMECH, Number.NaN, undefined),
        ).passed,
      ).toBe(false);
    });
  });

  describe('explicit distinction between design capacity and family-specific excess (Aerospace 50.3 / 50t, limit 50.25t)', () => {
    // Pinned MegaMek 48fcb2f64: TestXMLOption.java:54-55, TestEntity.java:1083 -> +0.25t aero allowance.
    it('reports 0.05t family excess against 50.25t limit alongside 0.3t over 50t design consistently', () => {
      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.AEROSPACE, 50.3, 50),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors[0].expected).toBe('<= 50.25 tons');
      expect(univ.errors[0].actual).toBe('50.3 tons');
      expect(univ.errors[0].message).toContain('50.25 tons');
      expect(univ.errors[0].message).toContain('0.05 tons');
      expect(univ.errors[0].message).toContain('50 tons design');
      expect(univ.errors[0].message).toContain('0.3 tons over design');

      const std = TotalWeightRule.validate(
        makeStandardContext({
          unitType: UnitType.AEROSPACE,
          tonnage: 50,
          totalWeight: 50.3,
        }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors[0].expected).toBe('<= 50.25');
      expect(std.errors[0].message).toContain('50.25t');
      expect(std.errors[0].message).toContain('50t design');
      expect(std.errors[0].suggestion).toContain('0.05 tons');
      expect(std.errors[0].suggestion).toContain('0.3 tons');

      const integrity = checkWeightConsistency({
        unitType: UnitType.AEROSPACE,
        tonnage: 50,
        totalWeight: 50.3,
      });
      expect(integrity).toHaveLength(1);
      expect(integrity[0].expected).toBe('<= 50.25');
      expect(integrity[0].actual).toBe('50.3');
      expect(integrity[0].message).toContain('50.25t');
      expect(integrity[0].message).toContain('0.05t');
      expect(integrity[0].message).toContain('0.3t');
    });
  });

  describe('StandardValidationRules.weight formatting through formatTonnage', () => {
    it('formats low-remaining warning and rounding warning cleanly without raw float interpolation', () => {
      const warnRemaining = TotalWeightRule.validate(
        makeStandardContext({ tonnage: 50, totalWeight: 49.804 }),
      );
      expect(warnRemaining.passed).toBe(true);
      expect(warnRemaining.warnings).toHaveLength(1);
      expect(warnRemaining.warnings[0].message).toBe(
        'Only 0.20 tons remaining',
      );

      const legalHundredth = WeightRoundingRule.validate(
        makeStandardContext({ totalWeight: 49.304 }),
      );
      expect(legalHundredth.passed).toBe(true);
      expect(legalHundredth.errors).toEqual([]);
      expect(legalHundredth.warnings).toEqual([]);
    });
  });

  describe('F6c & F7: explicit invalid capacity/negative mass, accurate paths, and 0.01 t policy', () => {
    it('rejects zero-ton chassis (0/0 and 0.1/0) with capacity path while allowing 0 t installed on positive chassis', () => {
      // 0 / 0 must fail across all three general validators with capacity path
      const univZeroZero = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLEMECH, 0, 0),
      );
      expect(univZeroZero.passed).toBe(false);
      expect(univZeroZero.errors).toHaveLength(1);
      expect(univZeroZero.errors[0].field).toBe('maxWeight');
      expect(univZeroZero.errors[0].actual).toBe('0 tons');

      const stdZeroZero = TotalWeightRule.validate(
        makeStandardContext({ tonnage: 0, totalWeight: 0 }),
      );
      expect(stdZeroZero.passed).toBe(false);
      expect(stdZeroZero.errors).toHaveLength(1);
      expect(stdZeroZero.errors[0].path).toBe('tonnage');
      expect(stdZeroZero.errors[0].actual).toBe('0');

      const integrityZeroZero = checkWeightConsistency({
        tonnage: 0,
        totalWeight: 0,
      });
      expect(integrityZeroZero).toHaveLength(1);
      expect(integrityZeroZero[0].path).toBe('tonnage');
      expect(integrityZeroZero[0].actual).toBe('0');

      // Legitimate zero installed mass on a positive chassis must pass
      expect(
        WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLEMECH, 0, 50),
        ).passed,
      ).toBe(true);
      expect(
        TotalWeightRule.validate(
          makeStandardContext({ tonnage: 50, totalWeight: 0 }),
        ).passed,
      ).toBe(true);
      expect(checkWeightConsistency({ tonnage: 50, totalWeight: 0 })).toEqual(
        [],
      );
    });

    it('rejects single-field negative or non-positive values when sibling field is omitted while keeping valid sparse records passing', () => {
      // Valid partial absence remains valid/skipped
      expect(
        WeightOverflowValidation.canValidate!(
          makeUniversalContext(UnitType.BATTLEMECH, 0, undefined),
        ),
      ).toBe(false);
      expect(
        TotalWeightRule.validate(makeStandardContext({ totalWeight: 0 }))
          .passed,
      ).toBe(true);
      expect(checkWeightConsistency({ totalWeight: 0 })).toEqual([]);

      // Explicit negative allocatedWeight alone
      for (const negUsed of [-5, -0.001]) {
        const ctx = makeUniversalContext(
          UnitType.BATTLEMECH,
          negUsed,
          undefined,
        );
        expect(WeightOverflowValidation.canValidate!(ctx)).toBe(true);
        const univ = WeightOverflowValidation.validate(ctx);
        expect(univ.passed).toBe(false);
        expect(univ.errors[0].field).toBe('allocatedWeight');
        expect(univ.errors[0].actual).toBe(`${negUsed} tons`);

        const std = TotalWeightRule.validate(
          makeStandardContext({ totalWeight: negUsed }),
        );
        expect(std.passed).toBe(false);
        expect(std.errors[0].path).toBe('totalWeight');
        expect(std.errors[0].actual).toBe(String(negUsed));

        const integrity = checkWeightConsistency({ totalWeight: negUsed });
        expect(integrity).toHaveLength(1);
        expect(integrity[0].path).toBe('totalWeight');
        expect(integrity[0].actual).toBe(String(negUsed));
      }

      // Explicit non-positive capacity alone
      for (const badCap of [0, -50, -0.001]) {
        const ctx = makeUniversalContext(
          UnitType.BATTLEMECH,
          undefined,
          badCap,
        );
        expect(WeightOverflowValidation.canValidate!(ctx)).toBe(true);
        const univ = WeightOverflowValidation.validate(ctx);
        expect(univ.passed).toBe(false);
        expect(univ.errors[0].field).toBe('maxWeight');
        expect(univ.errors[0].actual).toBe(`${badCap} tons`);

        const std = TotalWeightRule.validate(
          makeStandardContext({ tonnage: badCap }),
        );
        expect(std.passed).toBe(false);
        expect(std.errors[0].path).toBe('tonnage');
        expect(std.errors[0].actual).toBe(String(badCap));

        const integrity = checkWeightConsistency({ tonnage: badCap });
        expect(integrity).toHaveLength(1);
        expect(integrity[0].path).toBe('tonnage');
        expect(integrity[0].actual).toBe(String(badCap));
      }
    });

    it('attributes negative tonnage to tonnage/maxWeight with raw actual instead of blaming totalWeight', () => {
      const std = TotalWeightRule.validate(
        makeStandardContext({ tonnage: -50, totalWeight: 10 }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors).toHaveLength(1);
      expect(std.errors[0].path).toBe('tonnage');
      expect(std.errors[0].actual).toBe('-50');

      const integrity = checkWeightConsistency({
        tonnage: -50,
        totalWeight: 10,
      });
      expect(integrity).toHaveLength(1);
      expect(integrity[0].path).toBe('tonnage');
      expect(integrity[0].actual).toBe('-50');

      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLEMECH, 10, -50),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors).toHaveLength(1);
      expect(univ.errors[0].field).toBe('maxWeight');
      expect(univ.errors[0].actual).toBe('-50 tons');
    });

    it('surfaces both paths when both capacity and used weight are invalid', () => {
      const std = TotalWeightRule.validate(
        makeStandardContext({ tonnage: -50, totalWeight: -5 }),
      );
      expect(std.passed).toBe(false);
      expect(std.errors.map((e) => e.path)).toEqual(['tonnage', 'totalWeight']);

      const integrity = checkWeightConsistency({
        tonnage: -50,
        totalWeight: -5,
      });
      expect(integrity.map((i) => i.path)).toEqual(['tonnage', 'totalWeight']);

      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLEMECH, -5, -50),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors.map((e) => e.field)).toEqual([
        'maxWeight',
        'allocatedWeight',
      ]);
    });

    it('aligns WeightRoundingRule with 0.01 t policy (no false warning on 49.75 t) and rejects negative weights (F7)', () => {
      for (const legal of [0, 4.999, 49.75, 49.99, 50, 50.004, 50.5]) {
        const res = WeightRoundingRule.validate(
          makeStandardContext({ tonnage: 50, totalWeight: legal }),
        );
        expect(res.passed).toBe(true);
        expect(res.errors).toEqual([]);
        expect(res.warnings).toEqual([]);
      }

      for (const neg of [-5, -0.001]) {
        const res = WeightRoundingRule.validate(
          makeStandardContext({ tonnage: 50, totalWeight: neg }),
        );
        expect(res.passed).toBe(false);
        expect(res.errors).toHaveLength(1);
        expect(res.errors[0].severity).toBe(ValidationSeverity.ERROR);
        expect(res.errors[0].path).toBe('totalWeight');
        expect(res.errors[0].actual).toBe(String(neg));
      }
    });
  });
});
