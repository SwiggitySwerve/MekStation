import { getShutdownTN, getStartupTN } from '@/constants/heat';

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

describe('Heat System Constants', () => {
  describe('getShutdownTN', () => {
    it('returns 0 below heat 14', () => {
      expect(getShutdownTN(0)).toBe(0);
      expect(getShutdownTN(13)).toBe(0);
    });

    it('returns TN 4 at heat 14', () => {
      expect(getShutdownTN(14)).toBe(4);
    });

    it('follows formula TN = 4 + floor((heat-14)/4)*2', () => {
      expect(getShutdownTN(14)).toBe(4); // 4 + 0
      expect(getShutdownTN(15)).toBe(4); // 4 + 0
      expect(getShutdownTN(17)).toBe(4); // 4 + 0
      expect(getShutdownTN(18)).toBe(6); // 4 + 2
      expect(getShutdownTN(21)).toBe(6); // 4 + 2
      expect(getShutdownTN(22)).toBe(8); // 4 + 4
      expect(getShutdownTN(25)).toBe(8); // 4 + 4
      expect(getShutdownTN(26)).toBe(10); // 4 + 6
      expect(getShutdownTN(29)).toBe(10); // 4 + 6
    });

    it('returns Infinity at heat 30+', () => {
      expect(getShutdownTN(30)).toBe(Infinity);
      expect(getShutdownTN(50)).toBe(Infinity);
    });

    it('applies Hot Dog SPA target-number modifier', () => {
      expect(getShutdownTN(13, -1)).toBe(0);
      expect(getShutdownTN(14, -1)).toBe(3);
      expect(getShutdownTN(17, -1)).toBe(3);
      expect(getShutdownTN(18, -1)).toBe(5);
    });
  });

  describe('getStartupTN', () => {
    it('returns base TN 4 below threshold', () => {
      expect(getStartupTN(5)).toBe(4);
      expect(getStartupTN(13)).toBe(4);
    });

    it('uses same formula as shutdown at threshold', () => {
      expect(getStartupTN(14)).toBe(4);
      expect(getStartupTN(18)).toBe(6);
      expect(getStartupTN(22)).toBe(8);
    });

    it('returns valid TN even at 30+ (startup is always possible)', () => {
      const tn = getStartupTN(30);
      expect(tn).toBe(12);
      expect(isFinite(tn)).toBe(true);
    });

    it('applies Hot Dog SPA target-number modifier', () => {
      expect(getStartupTN(14, -1)).toBe(3);
      expect(getStartupTN(18, -1)).toBe(5);
    });
  });
});
