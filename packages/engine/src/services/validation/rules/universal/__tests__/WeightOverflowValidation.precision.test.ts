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

describe('Issue 7.3: honest unavailable-weight diagnostics, design vs family excess, and formatting', () => {
  describe('non-finite weights emit honest unavailable errors instead of em-dash overage copy', () => {
    it.each([
      ['NaN allocated', Number.NaN, 50],
      ['NaN max', 50, Number.NaN],
      ['Infinity allocated', Number.POSITIVE_INFINITY, 50],
      ['Infinity max', 50, Number.POSITIVE_INFINITY],
      ['MAX_VALUE allocated', Number.MAX_VALUE, 50],
    ])(
      'rejects %s honestly in WeightOverflowValidation',
      (_label, allocated, tonnage) => {
        const univ = WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLEMECH, allocated, tonnage),
        );
        expect(univ.passed).toBe(false);
        expect(univ.errors).toHaveLength(1);
        expect(univ.errors[0].message).toMatch(/unavailable/i);
        expect(univ.errors[0].message).not.toContain('exceeds maximum tonnage');
        expect(univ.errors[0].message).not.toContain('by — tons');
      },
    );
  });

  describe('sparse save compatibility vs explicit NaN detection', () => {
    it('keeps sparse records with genuinely omitted fields valid while flagging present NaN fields', () => {
      expect(
        WeightOverflowValidation.canValidate!(
          makeUniversalContext(UnitType.BATTLEMECH, undefined, 50),
        ),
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
    });
  });

  describe('F6c & F7: explicit invalid capacity/negative mass and accurate paths', () => {
    it('rejects zero-ton chassis (0/0) with capacity path while allowing 0 t installed on positive chassis', () => {
      // 0 / 0 must fail with the capacity path
      const univZeroZero = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLEMECH, 0, 0),
      );
      expect(univZeroZero.passed).toBe(false);
      expect(univZeroZero.errors).toHaveLength(1);
      expect(univZeroZero.errors[0].field).toBe('maxWeight');
      expect(univZeroZero.errors[0].actual).toBe('0 tons');

      // Legitimate zero installed mass on a positive chassis must pass
      expect(
        WeightOverflowValidation.validate(
          makeUniversalContext(UnitType.BATTLEMECH, 0, 50),
        ).passed,
      ).toBe(true);
    });

    it('rejects single-field negative or non-positive values when sibling field is omitted while keeping valid sparse records passing', () => {
      // Valid partial absence remains valid/skipped
      expect(
        WeightOverflowValidation.canValidate!(
          makeUniversalContext(UnitType.BATTLEMECH, 0, undefined),
        ),
      ).toBe(false);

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
      }
    });

    it('attributes negative capacity to maxWeight with raw actual', () => {
      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLEMECH, 10, -50),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors).toHaveLength(1);
      expect(univ.errors[0].field).toBe('maxWeight');
      expect(univ.errors[0].actual).toBe('-50 tons');
    });

    it('surfaces both paths when both capacity and used weight are invalid', () => {
      const univ = WeightOverflowValidation.validate(
        makeUniversalContext(UnitType.BATTLEMECH, -5, -50),
      );
      expect(univ.passed).toBe(false);
      expect(univ.errors.map((e) => e.field)).toEqual([
        'maxWeight',
        'allocatedWeight',
      ]);
    });
  });
});
