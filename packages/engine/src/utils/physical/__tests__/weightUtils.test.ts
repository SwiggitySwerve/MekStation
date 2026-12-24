import {
  isValidWeight,
  roundToHalfTon,
  ceilToHalfTon,
  floorToHalfTon,
} from '@/utils/physical/weightUtils';

describe('weightUtils', () => {
  describe('isValidWeight()', () => {
    it('should return true for valid weights', () => {
      expect(isValidWeight(0)).toBe(true);
      expect(isValidWeight(5)).toBe(true);
      expect(isValidWeight(50.5)).toBe(true);
    });

    it('should return false for negative weights', () => {
      expect(isValidWeight(-1)).toBe(false);
    });

    it('should return false for infinite weights', () => {
      expect(isValidWeight(Infinity)).toBe(false);
      expect(isValidWeight(-Infinity)).toBe(false);
    });

    it('should return false for NaN', () => {
      expect(isValidWeight(NaN)).toBe(false);
    });
  });

  describe('roundToHalfTon()', () => {
    it('should round to nearest half ton', () => {
      expect(roundToHalfTon(5.2)).toBe(5.0);
      expect(roundToHalfTon(5.3)).toBe(5.5);
      expect(roundToHalfTon(5.7)).toBe(5.5);
      expect(roundToHalfTon(5.8)).toBe(6.0);
    });

    it('should handle exact half tons', () => {
      expect(roundToHalfTon(5.5)).toBe(5.5);
      expect(roundToHalfTon(10.0)).toBe(10.0);
    });

    it('should return 0 for invalid input', () => {
      expect(roundToHalfTon(Infinity)).toBe(0);
      expect(roundToHalfTon(NaN)).toBe(0);
    });
  });

  describe('ceilToHalfTon()', () => {
    it('does not turn binary noise into a half-ton step in either direction', () => {
      expect(ceilToHalfTon(25 * 1.1)).toBe(27.5);
      expect(ceilToHalfTon(3.5000000000000004)).toBe(3.5);
      expect(floorToHalfTon(4.999999999999999)).toBe(5);
      expect(ceilToHalfTon(27.500001)).toBe(28);
      expect(floorToHalfTon(4.999999)).toBe(4.5);
      expect(ceilToHalfTon(2500000.000001)).toBe(2500000.5);
    });

    it('should round up to nearest half ton', () => {
      expect(ceilToHalfTon(5.1)).toBe(5.5);
      expect(ceilToHalfTon(5.5)).toBe(5.5);
      expect(ceilToHalfTon(5.6)).toBe(6.0);
    });

    it('should return 0 for invalid input', () => {
      expect(ceilToHalfTon(Infinity)).toBe(0);
      expect(ceilToHalfTon(NaN)).toBe(0);
    });
  });

  describe('floorToHalfTon()', () => {
    it('should round down to nearest half ton', () => {
      expect(floorToHalfTon(5.6)).toBe(5.5);
      expect(floorToHalfTon(5.5)).toBe(5.5);
      expect(floorToHalfTon(5.4)).toBe(5.0);
    });

    it('should return 0 for invalid input', () => {
      expect(floorToHalfTon(Infinity)).toBe(0);
      expect(floorToHalfTon(NaN)).toBe(0);
    });
  });
});
