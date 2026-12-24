import { calculateArmorPercentage } from '../PilotMechCardDataService';

// =============================================================================
// Tests
// =============================================================================

describe('PilotMechCardDataService', () => {
  describe('calculateArmorPercentage', () => {
    it('calculates 100% for full armor', () => {
      expect(calculateArmorPercentage(304, 304)).toBe(100);
    });

    it('calculates correct percentage for partial armor', () => {
      expect(calculateArmorPercentage(152, 304)).toBe(50);
    });

    it('returns 0 for no armor', () => {
      expect(calculateArmorPercentage(0, 304)).toBe(0);
    });

    it('handles zero max armor edge case', () => {
      expect(calculateArmorPercentage(100, 0)).toBe(0);
    });

    it('rounds to nearest integer', () => {
      expect(calculateArmorPercentage(100, 304)).toBe(33); // 32.89...
    });
  });
});
