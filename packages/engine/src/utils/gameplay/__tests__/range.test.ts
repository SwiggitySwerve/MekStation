/**
 * Range Tests
 * Tests for range calculations.
 */

import { describe, it, expect } from '@jest/globals';

import { RangeBracket } from '@/types/gameplay';
import {
  getRangeBracket,
  getRangeModifier,
  getWeaponRangeBracket,
  getMinimumRangePenalty,
  isAdjacent,
  type IWeaponRangeProfile,
} from '@/utils/gameplay/range';

describe('range', () => {
  // =========================================================================
  // Range Bracket Determination
  // =========================================================================

  describe('getRangeBracket()', () => {
    it('should return Short for 0-3 hexes', () => {
      expect(getRangeBracket(0)).toBe(RangeBracket.Short);
      expect(getRangeBracket(1)).toBe(RangeBracket.Short);
      expect(getRangeBracket(2)).toBe(RangeBracket.Short);
      expect(getRangeBracket(3)).toBe(RangeBracket.Short);
    });

    it('should return Medium for 4-6 hexes', () => {
      expect(getRangeBracket(4)).toBe(RangeBracket.Medium);
      expect(getRangeBracket(5)).toBe(RangeBracket.Medium);
      expect(getRangeBracket(6)).toBe(RangeBracket.Medium);
    });

    it('should return Long for 7-15 hexes', () => {
      expect(getRangeBracket(7)).toBe(RangeBracket.Long);
      expect(getRangeBracket(10)).toBe(RangeBracket.Long);
      expect(getRangeBracket(15)).toBe(RangeBracket.Long);
    });

    it('should return Extreme for 16+ hexes', () => {
      expect(getRangeBracket(16)).toBe(RangeBracket.Extreme);
      expect(getRangeBracket(20)).toBe(RangeBracket.Extreme);
      expect(getRangeBracket(100)).toBe(RangeBracket.Extreme);
    });
  });

  describe('getRangeModifier()', () => {
    it('should return correct modifiers for each bracket', () => {
      expect(getRangeModifier(RangeBracket.Short)).toBe(0);
      expect(getRangeModifier(RangeBracket.Medium)).toBe(2);
      expect(getRangeModifier(RangeBracket.Long)).toBe(4);
      expect(getRangeModifier(RangeBracket.Extreme)).toBe(6);
    });
  });

  // =========================================================================
  // Weapon Range Checking
  // =========================================================================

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
    it('should be in range within max range', () => {
      expect(getWeaponRangeBracket(5, mediumLaserRange)).not.toBe(
        RangeBracket.OutOfRange,
      );
      expect(getWeaponRangeBracket(9, mediumLaserRange)).not.toBe(
        RangeBracket.OutOfRange,
      );
    });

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

    it('should return OutOfRange for weapons without extreme', () => {
      expect(getWeaponRangeBracket(10, mediumLaserRange)).toBe(
        RangeBracket.OutOfRange,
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

  // =========================================================================
  // Range Helpers
  // =========================================================================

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
