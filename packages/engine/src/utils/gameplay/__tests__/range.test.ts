import { describe, it, expect } from '@jest/globals';

import { RangeBracket } from '@/types/gameplay';
import {
  getRangeBracket,
  getWeaponRangeBracket,
  getMinimumRangePenalty,
  isAdjacent,
  type IWeaponRangeProfile,
} from '@/utils/gameplay/range';

describe('range', () => {
  describe('getRangeBracket()', () => {
    it.each([
      ['Short', '0-3', [0, 1, 2, 3], RangeBracket.Short],
      ['Medium', '4-6', [4, 5, 6], RangeBracket.Medium],
      ['Long', '7-15', [7, 10, 15], RangeBracket.Long],
      ['Extreme', '16+', [16, 20, 100], RangeBracket.Extreme],
    ])('should return %s for %s hexes', (_name, _span, distances, bracket) => {
      for (const distance of distances)
        expect(getRangeBracket(distance)).toBe(bracket);
    });
  });

  const mediumLaserRange: IWeaponRangeProfile = {
    short: 3,
    medium: 6,
    long: 9,
  };

  const lrmRange: IWeaponRangeProfile = {
    short: 7,
    medium: 14,
    long: 21,
    minimum: 6,
  };

  describe('getWeaponRangeBracket() at the maximum range', () => {
    it('should be out of range beyond max range', () => {
      expect(getWeaponRangeBracket(10, mediumLaserRange)).toBe(
        RangeBracket.OutOfRange,
      );
      expect(getWeaponRangeBracket(15, mediumLaserRange)).toBe(
        RangeBracket.OutOfRange,
      );
    });
  });

  describe('getWeaponRangeBracket()', () => {
    it('should use weapon-specific ranges', () => {
      expect(getWeaponRangeBracket(3, mediumLaserRange)).toBe(
        RangeBracket.Short,
      );
      expect(getWeaponRangeBracket(4, mediumLaserRange)).toBe(
        RangeBracket.Medium,
      );
      expect(getWeaponRangeBracket(7, mediumLaserRange)).toBe(
        RangeBracket.Long,
      );
    });
  });

  describe('getMinimumRangePenalty()', () => {
    it('should return 0 for weapons without minimum range', () => {
      expect(getMinimumRangePenalty(1, mediumLaserRange)).toBe(0);
      expect(getMinimumRangePenalty(3, mediumLaserRange)).toBe(0);
    });

    it('should return 0 for targets outside minimum range', () => {
      expect(getMinimumRangePenalty(7, lrmRange)).toBe(0);
      expect(getMinimumRangePenalty(10, lrmRange)).toBe(0);
    });

    it('should return penalty for targets inside minimum range', () => {
      // min 6, at range 5: penalty = 6 - 5 + 1 = 2
      expect(getMinimumRangePenalty(5, lrmRange)).toBe(2);
      // min 6, at range 3: penalty = 6 - 3 + 1 = 4
      expect(getMinimumRangePenalty(3, lrmRange)).toBe(4);
      // min 6, at range 1: penalty = 6 - 1 + 1 = 6
      expect(getMinimumRangePenalty(1, lrmRange)).toBe(6);
    });
  });

  describe('isAdjacent()', () => {
    it('should return true for adjacent hexes', () => {
      expect(isAdjacent({ q: 0, r: 0 }, { q: 1, r: 0 })).toBe(true);
      expect(isAdjacent({ q: 0, r: 0 }, { q: 0, r: 1 })).toBe(true);
    });

    it('should return false for non-adjacent hexes', () => {
      expect(isAdjacent({ q: 0, r: 0 }, { q: 2, r: 0 })).toBe(false);
      expect(isAdjacent({ q: 0, r: 0 }, { q: 0, r: 0 })).toBe(false);
    });
  });
});
