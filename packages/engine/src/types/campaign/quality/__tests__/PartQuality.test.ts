/**
 * PartQuality enum and helper function tests
 * TDD approach: A=worst (TN +3), F=best (TN -2)
 * Matches MekHQ PartQuality.java (ordinal 0=A through 5=F)
 */

import {
  PartQuality,
  QUALITY_TN_MODIFIER,
  QUALITY_ORDER,
  degradeQuality,
  improveQuality,
  getQualityDisplayName,
} from '../PartQuality';

describe('PartQuality Enum', () => {
  describe('Enum Values', () => {
    it('should have exactly 6 quality grades', () => {
      const values = Object.values(PartQuality);
      expect(values).toHaveLength(6);
    });

    it('should define grades A through F', () => {
      expect(PartQuality.A).toBe('A');
      expect(PartQuality.B).toBe('B');
      expect(PartQuality.C).toBe('C');
      expect(PartQuality.D).toBe('D');
      expect(PartQuality.E).toBe('E');
      expect(PartQuality.F).toBe('F');
    });
  });

  // grade, TN modifier, one step worse, one step better (A and F stay put)
  describe('each grade', () => {
    it.each([
      [PartQuality.A, 3, PartQuality.A, PartQuality.B],
      [PartQuality.B, 2, PartQuality.A, PartQuality.C],
      [PartQuality.C, 1, PartQuality.B, PartQuality.D],
      [PartQuality.D, 0, PartQuality.C, PartQuality.E],
      [PartQuality.E, -1, PartQuality.D, PartQuality.F],
      [PartQuality.F, -2, PartQuality.E, PartQuality.F],
    ])('grade %s', (grade, modifier, worse, better) => {
      expect(QUALITY_TN_MODIFIER[grade]).toBe(modifier);
      expect(degradeQuality(grade)).toBe(worse);
      expect(improveQuality(grade)).toBe(better);
    });
  });

  describe('QUALITY_ORDER', () => {
    it('should contain all 6 quality grades in order A through F', () => {
      expect(QUALITY_ORDER).toEqual([
        PartQuality.A,
        PartQuality.B,
        PartQuality.C,
        PartQuality.D,
        PartQuality.E,
        PartQuality.F,
      ]);
    });

    it('should be readonly (frozen)', () => {
      expect(Object.isFrozen(QUALITY_ORDER)).toBe(true);
    });
  });

  describe('getQualityDisplayName()', () => {
    it('should return descriptive name for A (worst)', () => {
      expect(getQualityDisplayName(PartQuality.A)).toBe('A (Worst)');
    });

    it('should return descriptive name for D (standard)', () => {
      expect(getQualityDisplayName(PartQuality.D)).toBe('D (Standard)');
    });

    it('should return descriptive name for F (best)', () => {
      expect(getQualityDisplayName(PartQuality.F)).toBe('F (Best)');
    });

    it('should return descriptive names for all grades', () => {
      const allQualities = Object.values(PartQuality);
      allQualities.forEach((quality) => {
        const name = getQualityDisplayName(quality);
        expect(typeof name).toBe('string');
        expect(name.length).toBeGreaterThan(0);
        expect(name).toContain(quality);
      });
    });
  });
});
