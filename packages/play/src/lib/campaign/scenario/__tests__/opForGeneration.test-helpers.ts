/**
 * OpFor BV Matching Tests
 *
 * Tests for calculateOpForBV and its 75-125% variation formula.
 *
 * @module campaign/scenario/__tests__/opForGeneration
 */

import { calculateOpForBV } from '../opForGeneration';

// =============================================================================
// calculateOpForBV Tests
// =============================================================================

describe('calculateOpForBV', () => {
  describe('Variation Formula (75-125%)', () => {
    it('should apply variation formula: (randomInt(8) - 3) * 5', () => {
      // Test all 8 possible random values (0-7)
      // Expected variations: -15, -10, -5, 0, 5, 10, 15, 20
      // Expected percentages: 85%, 90%, 95%, 100%, 105%, 110%, 115%, 120%

      const testCases = [
        { randomValue: 0 / 8, expectedVariation: -15, expectedPct: 85 },
        { randomValue: 1 / 8, expectedVariation: -10, expectedPct: 90 },
        { randomValue: 2 / 8, expectedVariation: -5, expectedPct: 95 },
        { randomValue: 3 / 8, expectedVariation: 0, expectedPct: 100 },
        { randomValue: 4 / 8, expectedVariation: 5, expectedPct: 105 },
        { randomValue: 5 / 8, expectedVariation: 10, expectedPct: 110 },
        { randomValue: 6 / 8, expectedVariation: 15, expectedPct: 115 },
        { randomValue: 7 / 8, expectedVariation: 20, expectedPct: 120 },
      ];

      testCases.forEach(({ randomValue, expectedPct }) => {
        const playerBV = 100;
        const difficulty = 1.0;
        const result = calculateOpForBV(
          playerBV,
          difficulty,
          () => randomValue,
        );

        // Expected: 100 * 1.0 * (expectedPct / 100) = expectedPct
        expect(result).toBe(expectedPct);
      });
    });
  });

  describe('Difficulty Multiplier', () => {
    it('should combine difficulty and variation correctly', () => {
      const playerBV = 100;
      const difficulty = 1.5;
      const result = calculateOpForBV(playerBV, difficulty, () => 4 / 8); // 105% variation

      // 100 * 1.5 * 1.05 = 157.5 → 158 (rounded)
      expect(result).toBe(158);
    });
  });
});
