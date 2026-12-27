import { describe, expect, it } from '@jest/globals';

import {
  MovementType,
  RangeBracket,
  getRangeBracket,
  calculateToHit,
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

describe('getRangeBracket', () => {
  const shortRange = 3;
  const mediumRange = 6;
  const longRange = 15;

  it.each([
    ['Short', 'range 0', 0, RangeBracket.Short],
    ['Short', 'range equal to short range', 3, RangeBracket.Short],
    ['Medium', 'range just above short', 4, RangeBracket.Medium],
    ['Medium', 'range equal to medium range', 6, RangeBracket.Medium],
    ['Long', 'range just above medium', 7, RangeBracket.Long],
    ['Long', 'range equal to long range', 15, RangeBracket.Long],
    ['OutOfRange', 'range beyond long', 16, RangeBracket.OutOfRange],
  ])('should return %s for %s', (_name, _where, distance, bracket) => {
    expect(getRangeBracket(distance, shortRange, mediumRange, longRange)).toBe(
      bracket,
    );
  });

  it('should handle artillery weapon with extreme range', () => {
    // Artillery example: short 7, medium 14, long 21, extreme 42
    expect(getRangeBracket(7, 7, 14, 21, 42)).toBe(RangeBracket.Short);
    expect(getRangeBracket(14, 7, 14, 21, 42)).toBe(RangeBracket.Medium);
    expect(getRangeBracket(21, 7, 14, 21, 42)).toBe(RangeBracket.Long);
    expect(getRangeBracket(30, 7, 14, 21, 42)).toBe(RangeBracket.Extreme);
    expect(getRangeBracket(42, 7, 14, 21, 42)).toBe(RangeBracket.Extreme);
    expect(getRangeBracket(43, 7, 14, 21, 42)).toBe(RangeBracket.OutOfRange);
  });
});

describe('calculateToHit attacker movement', () => {
  it('should include TacOps Sprint attacker movement modifier', () => {
    const result = calculateToHit(
      createTestAttackerState({ movementType: MovementType.Sprint }),
      createTestTargetState(),
      RangeBracket.Short,
      1,
    );
    expect(result.finalToHit).toBe(6); // 4 + 2
  });
});
