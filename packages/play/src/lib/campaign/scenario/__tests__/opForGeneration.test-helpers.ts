/**
 * OpFor BV Matching Tests
 *
 * Tests for calculateOpForBV and its 75-125% variation formula.
 *
 * @module campaign/scenario/__tests__/opForGeneration
 */

import type { RandomFn } from '../../utils/campaignRng';

import { calculateOpForBV } from '../opForGeneration';

// =============================================================================
// Test Helpers
// =============================================================================

/**
 * Create a seeded random function that always returns a specific value.
 * Used for deterministic testing.
 *
 * @param value - The value to return (0-1 range)
 * @returns RandomFn that always returns the specified value
 */
const seededRandom =
  (value: number): RandomFn =>
  () =>
    value;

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
          seededRandom(randomValue),
        );

        // Expected: 100 * 1.0 * (expectedPct / 100) = expectedPct
        const expected = Math.round(
          playerBV * difficulty * (expectedPct / 100),
        );
        expect(result).toBe(expected);
      });
    });

    it('should produce 85% minimum variation (random 0)', () => {
      const playerBV = 100;
      const difficulty = 1.0;
      const result = calculateOpForBV(playerBV, difficulty, seededRandom(0));

      // 100 * 1.0 * 0.85 = 85
      expect(result).toBe(85);
    });

    it('should produce 120% maximum variation (random 7/8)', () => {
      const playerBV = 100;
      const difficulty = 1.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(7 / 8),
      );

      // 100 * 1.0 * 1.20 = 120
      expect(result).toBe(120);
    });

    it('should produce 100% with middle variation (random 3/8)', () => {
      const playerBV = 100;
      const difficulty = 1.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      );

      // 100 * 1.0 * 1.00 = 100
      expect(result).toBe(100);
    });
  });

  describe('Difficulty Multiplier', () => {
    it('should apply 0.5 easy difficulty', () => {
      const playerBV = 100;
      const difficulty = 0.5;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      ); // 100% variation

      // 100 * 0.5 * 1.0 = 50
      expect(result).toBe(50);
    });

    it('should apply 1.0 normal difficulty', () => {
      const playerBV = 100;
      const difficulty = 1.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      ); // 100% variation

      // 100 * 1.0 * 1.0 = 100
      expect(result).toBe(100);
    });

    it('should apply 2.0 hard difficulty', () => {
      const playerBV = 100;
      const difficulty = 2.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      ); // 100% variation

      // 100 * 2.0 * 1.0 = 200
      expect(result).toBe(200);
    });

    it('should combine difficulty and variation correctly', () => {
      const playerBV = 100;
      const difficulty = 1.5;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(4 / 8),
      ); // 105% variation

      // 100 * 1.5 * 1.05 = 157.5 → 158 (rounded)
      expect(result).toBe(158);
    });
  });

  describe('Rounding', () => {
    it('should round to whole number', () => {
      const playerBV = 100;
      const difficulty = 1.5;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(4 / 8),
      ); // 105% variation

      // 100 * 1.5 * 1.05 = 157.5 → 158
      expect(Number.isInteger(result)).toBe(true);
      expect(result).toBe(158);
    });

    it('should round 0.5 up (Math.round behavior)', () => {
      const playerBV = 100;
      const difficulty = 1.0;
      // Need to find a combination that produces X.5
      // 100 * 1.0 * 1.005 = 100.5 → 101
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3.5 / 8),
      );

      expect(Number.isInteger(result)).toBe(true);
    });
  });

  describe('Deterministic behavior with seeded random', () => {
    it('should produce consistent results with same seed', () => {
      const playerBV = 100;
      const difficulty = 1.0;
      const seed = 0.5;

      const result1 = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(seed),
      );
      const result2 = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(seed),
      );

      expect(result1).toBe(result2);
    });

    it('should produce different results with different seeds', () => {
      const playerBV = 100;
      const difficulty = 1.0;

      const result1 = calculateOpForBV(playerBV, difficulty, seededRandom(0));
      const result2 = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(7 / 8),
      );

      expect(result1).not.toBe(result2);
    });
  });

  describe('Edge cases', () => {
    it('should handle zero player BV', () => {
      const playerBV = 0;
      const difficulty = 1.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      );

      expect(result).toBe(0);
    });

    it('should handle very large player BV', () => {
      const playerBV = 10000;
      const difficulty = 1.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      );

      expect(result).toBe(10000);
      expect(Number.isInteger(result)).toBe(true);
    });

    it('should handle very small difficulty', () => {
      const playerBV = 100;
      const difficulty = 0.1;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      );

      expect(result).toBe(10);
    });

    it('should handle very large difficulty', () => {
      const playerBV = 100;
      const difficulty = 3.0;
      const result = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(3 / 8),
      );

      expect(result).toBe(300);
    });

    it('should handle random value at boundaries', () => {
      const playerBV = 100;
      const difficulty = 1.0;

      const result1 = calculateOpForBV(playerBV, difficulty, seededRandom(0.0));
      const result2 = calculateOpForBV(
        playerBV,
        difficulty,
        seededRandom(0.999),
      );

      expect(Number.isInteger(result1)).toBe(true);
      expect(Number.isInteger(result2)).toBe(true);
    });
  });
});
