/**
 * Formula Evaluator Tests
 *
 * Tests for the formula evaluation engine.
 * This is a pure service with no external dependencies.
 */

import { FormulaEvaluator } from '@/services/equipment/FormulaEvaluator';
import {
  fixed,
  ceilDivide,
  multiply,
  multiplyRound,
  equalsWeight,
  min,
  max,
  type IFormula,
} from '@/types/equipment/VariableEquipment';

describe('FormulaEvaluator', () => {
  let evaluator: FormulaEvaluator;

  beforeEach(() => {
    evaluator = new FormulaEvaluator();
  });

  // ============================================================================
  // FIXED Formula
  // ============================================================================
  describe('FIXED formula', () => {
    it('should return the fixed value', () => {
      expect(evaluator.evaluate(fixed(5), {})).toBe(5);
      expect(evaluator.evaluate(fixed(0), {})).toBe(0);
      expect(evaluator.evaluate(fixed(100), {})).toBe(100);
    });

    it('should support decimal values', () => {
      expect(evaluator.evaluate(fixed(0.5), {})).toBe(0.5);
      expect(evaluator.evaluate(fixed(3.75), {})).toBe(3.75);
    });

    it('should throw for missing value', () => {
      expect(() => evaluator.evaluate({ type: 'FIXED' }, {})).toThrow();
    });
  });

  // ============================================================================
  // CEIL_DIVIDE Formula
  // ============================================================================
  describe('CEIL_DIVIDE formula', () => {
    it('should throw for missing field', () => {
      const formula = ceilDivide('tonnage', 15);
      expect(() => evaluator.evaluate(formula, {})).toThrow(
        'Missing required context field',
      );
    });

    it('should throw for zero divisor', () => {
      expect(() =>
        evaluator.evaluate(
          { type: 'CEIL_DIVIDE', field: 'tonnage', divisor: 0 },
          { tonnage: 50 },
        ),
      ).toThrow();
    });

    it('opts into gram-truncated whole-ton ceiling only when nativeTonCeiling is set', () => {
      let sum25x02 = 0;
      for (let i = 0; i < 25; i++) sum25x02 += 0.2; // 5.000000000000002

      const generic = ceilDivide('directFireWeaponTonnage', 5);
      const nativeCeiling = { ...generic, nativeTonCeiling: true };

      expect(
        evaluator.evaluate(generic, { directFireWeaponTonnage: sum25x02 }),
      ).toBe(2);
      expect(
        evaluator.evaluate(nativeCeiling, {
          directFireWeaponTonnage: sum25x02,
        }),
      ).toBe(1);
      expect(
        evaluator.evaluate(nativeCeiling, {
          directFireWeaponTonnage: 5.000005,
        }),
      ).toBe(2);
    });
  });

  // ============================================================================
  // FLOOR_DIVIDE Formula
  // ============================================================================
  describe('FLOOR_DIVIDE formula', () => {
    it('should floor correctly with non-divisible values', () => {
      const formula: IFormula = {
        type: 'FLOOR_DIVIDE',
        field: 'value',
        divisor: 3,
      };
      expect(evaluator.evaluate(formula, { value: 10 })).toBe(3); // floor(10/3) = 3
      expect(evaluator.evaluate(formula, { value: 11 })).toBe(3);
      expect(evaluator.evaluate(formula, { value: 12 })).toBe(4);
    });
  });

  // ============================================================================
  // MULTIPLY Formula
  // ============================================================================
  describe('MULTIPLY formula', () => {
    it('preserves raw binary64 multiplication precision without pre-rounding terms', () => {
      const formula = multiply('engineWeight', 0.1);
      expect(evaluator.evaluate(formula, { engineWeight: 0.05 })).toBe(
        0.05 * 0.1,
      );
      expect(evaluator.evaluate(formula, { engineWeight: 0.05 })).not.toBe(
        0.005,
      );
    });

    it('should throw for missing multiplier', () => {
      expect(() =>
        evaluator.evaluate(
          { type: 'MULTIPLY', field: 'tonnage' },
          { tonnage: 50 },
        ),
      ).toThrow();
    });
  });

  // ============================================================================
  // MULTIPLY_ROUND Formula
  // ============================================================================
  describe('MULTIPLY_ROUND formula', () => {
    it('should throw for missing roundTo', () => {
      expect(() =>
        evaluator.evaluate(
          { type: 'MULTIPLY_ROUND', field: 'tonnage', multiplier: 0.05 },
          { tonnage: 50 },
        ),
      ).toThrow();
    });

    // MegaMek 48fcb2f64: MiscType.java:518-539; RoundWeight.java:56-68,92-96,119-121.
    describe('nativeTonRounding gram-truncated STANDARD ceiling', () => {
      it('supports kilogram ceiling (roundTo: 0.001) at exact, +1g, -1g, and sub-gram boundaries', () => {
        const nativeKg = {
          ...multiplyRound('engineWeight', 0.1, 0.001),
          nativeTonRounding: true,
        };
        // 50 kg engine -> 5 kg exact (raw 0.05 * 0.1 = 0.005000000000000001).
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.05 })).toBe(
          0.005,
        );
        // Exact +1 g and -1 g controls around the 5 kg and 4 kg ceiling boundaries.
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.05001 })).toBe(
          0.006,
        );
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.04999 })).toBe(
          0.005,
        );
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.04 })).toBe(
          0.004,
        );
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.04001 })).toBe(
          0.005,
        );
        // Sub-gram noise (< 0.5 g) truncates to nearest gram per RoundWeight.truncate;
        // 0.5 g rounds up to the next gram and trips the kilogram ceiling.
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.050001 })).toBe(
          0.005,
        );
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.049999 })).toBe(
          0.005,
        );
        expect(evaluator.evaluate(nativeKg, { engineWeight: 0.050005 })).toBe(
          0.006,
        );

        // Direct 1-gram-above and 1-gram-below controls with multiplier 1.
        const directKg = {
          ...multiplyRound('mass', 1, 0.001),
          nativeTonRounding: true,
        };
        expect(evaluator.evaluate(directKg, { mass: 0.005 })).toBe(0.005);
        expect(evaluator.evaluate(directKg, { mass: 0.005001 })).toBe(0.006);
        expect(evaluator.evaluate(directKg, { mass: 0.004999 })).toBe(0.005);

        // Exact 2,007 kg must not overshoot via fractional-ton round-trip.
        expect(evaluator.evaluate(nativeKg, { engineWeight: 20.07 })).toBe(
          2.007,
        );
        expect(evaluator.evaluate(nativeKg, { engineWeight: 20.07001 })).toBe(
          2.008,
        );
      });

      it('preserves half-ton ceiling (roundTo: 0.5) and keeps non-native formulas unchanged', () => {
        const genericKg = multiplyRound('engineWeight', 0.1, 0.001);
        expect(evaluator.evaluate(genericKg, { engineWeight: 0.05 })).toBe(
          0.006,
        );

        const nativeHalf = {
          ...multiplyRound('mass', 1, 0.5),
          nativeTonRounding: true,
        };
        expect(evaluator.evaluate(nativeHalf, { mass: 3.5 })).toBe(3.5);
        expect(evaluator.evaluate(nativeHalf, { mass: 3.500001 })).toBe(4);
        expect(evaluator.evaluate(nativeHalf, { mass: 3.499999 })).toBe(3.5);
      });

      it('rejects nativeTonRounding for unsupported increments', () => {
        expect(() =>
          evaluator.evaluate(
            { ...multiplyRound('tonnage', 0.05, 1), nativeTonRounding: true },
            { tonnage: 50 },
          ),
        ).toThrow(
          'Native ton rounding requires half-ton or kilogram precision',
        );
        expect(() =>
          evaluator.evaluate(
            {
              ...multiplyRound('tonnage', 0.05, 0.25),
              nativeTonRounding: true,
            },
            { tonnage: 50 },
          ),
        ).toThrow(
          'Native ton rounding requires half-ton or kilogram precision',
        );
      });
    });
  });

  // ============================================================================
  // EQUALS_WEIGHT Formula
  // ============================================================================
  describe('EQUALS_WEIGHT formula', () => {
    it('should return weight from context', () => {
      expect(evaluator.evaluate(equalsWeight(), { weight: 5 })).toBe(5);
      expect(evaluator.evaluate(equalsWeight(), { weight: 3.5 })).toBe(3.5);
    });

    it('should throw if weight not in context', () => {
      expect(() => evaluator.evaluate(equalsWeight(), {})).toThrow(
        'EQUALS_WEIGHT requires weight',
      );
    });
  });

  // ============================================================================
  // EQUALS_FIELD Formula
  // ============================================================================
  describe('EQUALS_FIELD formula', () => {
    const equalsField = (field: string): IFormula => ({
      type: 'EQUALS_FIELD',
      field,
    });

    it('should return the field value directly', () => {
      expect(evaluator.evaluate(equalsField('tonnage'), { tonnage: 50 })).toBe(
        50,
      );
      expect(
        evaluator.evaluate(equalsField('engineRating'), { engineRating: 300 }),
      ).toBe(300);
    });

    it('should throw for missing field', () => {
      expect(() => evaluator.evaluate(equalsField('missing'), {})).toThrow(
        'Missing required context field',
      );
    });
  });

  // ============================================================================
  // MIN Formula
  // ============================================================================
  describe('MIN formula', () => {
    it('should return minimum of multiple formulas', () => {
      const formula = min(fixed(10), fixed(5), fixed(8), fixed(3));
      expect(evaluator.evaluate(formula, {})).toBe(3);
    });

    it('should work with computed values', () => {
      const formula = min(
        ceilDivide('tonnage', 10), // 50/10 = 5
        fixed(3),
      );
      expect(evaluator.evaluate(formula, { tonnage: 50 })).toBe(3);
    });

    it('should return 0 for empty MIN', () => {
      expect(evaluator.evaluate({ type: 'MIN', formulas: [] }, {})).toBe(0);
    });
  });

  // ============================================================================
  // MAX Formula
  // ============================================================================
  describe('MAX formula', () => {
    it('should return maximum of multiple formulas', () => {
      const formula = max(fixed(10), fixed(5), fixed(8), fixed(12));
      expect(evaluator.evaluate(formula, {})).toBe(12);
    });

    it('should work with computed values', () => {
      const formula = max(ceilDivide('tonnage', 10), fixed(1));
      expect(evaluator.evaluate(formula, { tonnage: 50 })).toBe(5);
      expect(evaluator.evaluate(formula, { tonnage: 5 })).toBe(1);
    });
  });

  // ============================================================================
  // PLUS Formula
  // ============================================================================
  describe('PLUS formula', () => {
    it('should throw for missing base', () => {
      expect(() =>
        evaluator.evaluate({ type: 'PLUS', bonus: 1 } as IFormula, {}),
      ).toThrow();
    });

    it('should throw for missing bonus', () => {
      expect(() =>
        evaluator.evaluate({ type: 'PLUS', base: fixed(5) } as IFormula, {}),
      ).toThrow();
    });
  });

  // ============================================================================
  // validateContext
  // ============================================================================
  describe('validateContext', () => {
    it('should return empty array when all fields present', () => {
      const formula = ceilDivide('tonnage', 15);
      expect(evaluator.validateContext(formula, { tonnage: 50 })).toEqual([]);
    });

    it('should return missing fields', () => {
      const formula = ceilDivide('tonnage', 15);
      expect(evaluator.validateContext(formula, {})).toEqual(['tonnage']);
    });

    it('should handle nested formulas', () => {
      const formula = min(
        ceilDivide('tonnage', 10),
        ceilDivide('engineRating', 25),
      );
      expect(evaluator.validateContext(formula, {})).toEqual([
        'tonnage',
        'engineRating',
      ]);
      expect(evaluator.validateContext(formula, { tonnage: 50 })).toEqual([
        'engineRating',
      ]);
    });
  });

  // ============================================================================
  // getRequiredFields
  // ============================================================================
  describe('getRequiredFields', () => {
    it('should return empty for FIXED', () => {
      expect(evaluator.getRequiredFields(fixed(5))).toEqual([]);
    });

    it('should return weight for EQUALS_WEIGHT', () => {
      expect(evaluator.getRequiredFields(equalsWeight())).toEqual(['weight']);
    });

    it('should deduplicate fields from nested formulas', () => {
      const formula = min(ceilDivide('tonnage', 10), ceilDivide('tonnage', 15));
      expect(evaluator.getRequiredFields(formula)).toEqual(['tonnage']);
    });

    it('should collect fields from multiple nested formulas', () => {
      const formula = min(
        ceilDivide('tonnage', 10),
        ceilDivide('engineRating', 25),
        multiply('engineWeight', 0.1),
      );
      expect(evaluator.getRequiredFields(formula)).toEqual([
        'tonnage',
        'engineRating',
        'engineWeight',
      ]);
    });
  });
});
