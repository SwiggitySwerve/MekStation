import {
  nonPositiveTonnageErrors,
  pushTonnageRangeErrors,
} from '@/utils/validation/unitTonnage';

describe('unitTonnage validation (F6a)', () => {
  describe('nonPositiveTonnageErrors', () => {
    it('accepts positive finite tonnages including sub-5t small support values', () => {
      for (const tonnage of [0.001, 0.5, 4.999, 5, 50, 250000]) {
        expect(nonPositiveTonnageErrors(tonnage)).toEqual([]);
      }
    });

    it.each([
      ['zero', 0],
      ['negative zero', -0],
      ['negative', -10],
      ['sub-hundredth negative', -0.001],
      ['NaN', Number.NaN],
      ['positive infinity', Number.POSITIVE_INFINITY],
      ['negative infinity', Number.NEGATIVE_INFINITY],
    ])('rejects %s tonnage instead of failing open', (_label, tonnage) => {
      expect(nonPositiveTonnageErrors(tonnage)).toEqual([
        'Tonnage must be greater than 0',
      ]);
    });
  });

  describe('pushTonnageRangeErrors', () => {
    it('accepts finite tonnages within inclusive bounds', () => {
      const errors: string[] = [];
      pushTonnageRangeErrors(errors, 5, {
        label: 'Aerospace fighter',
        min: 5,
        max: 100,
      });
      pushTonnageRangeErrors(errors, 100, {
        label: 'Aerospace fighter',
        min: 5,
        max: 100,
      });
      expect(errors).toEqual([]);
    });

    it.each([
      ['NaN', Number.NaN],
      ['positive infinity', Number.POSITIVE_INFINITY],
      ['negative infinity', Number.NEGATIVE_INFINITY],
    ])('rejects %s tonnage even with range bounds', (_label, tonnage) => {
      const bothBounds: string[] = [];
      pushTonnageRangeErrors(bothBounds, tonnage, {
        label: 'Vehicle',
        min: 5,
        max: 100,
      });
      expect(bothBounds).toHaveLength(1);
      expect(bothBounds[0]).toMatch(/finite/i);
    });

    it('preserves min and max bound messages for finite out-of-range values', () => {
      const low: string[] = [];
      pushTonnageRangeErrors(low, 0, {
        label: 'Aerospace fighter',
        min: 5,
        max: 100,
      });
      expect(low).toEqual([
        'Aerospace fighter tonnage must be at least 5 tons',
      ]);

      const high: string[] = [];
      pushTonnageRangeErrors(high, 105, {
        label: 'Aerospace fighter',
        min: 5,
        max: 100,
      });
      expect(high).toEqual([
        'Aerospace fighter tonnage cannot exceed 100 tons',
      ]);
    });
  });
});
