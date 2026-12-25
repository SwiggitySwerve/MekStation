import { describe, expect, it } from '@jest/globals';

import {
  MovementType,
  RangeBracket,
  getRangeBracket,
  calculateToHit,
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

// =============================================================================
// getRangeBracket Tests
// =============================================================================

describe('getRangeBracket', () => {
  const shortRange = 3;
  const mediumRange = 6;
  const longRange = 15;

  it('should return Short for range 0', () => {
    expect(getRangeBracket(0, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.Short,
    );
  });

  it('should return Short for range equal to short range', () => {
    expect(getRangeBracket(3, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.Short,
    );
  });

  it('should return Medium for range just above short', () => {
    expect(getRangeBracket(4, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.Medium,
    );
  });

  it('should return Medium for range equal to medium range', () => {
    expect(getRangeBracket(6, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.Medium,
    );
  });

  it('should return Long for range just above medium', () => {
    expect(getRangeBracket(7, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.Long,
    );
  });

  it('should return Long for range equal to long range', () => {
    expect(getRangeBracket(15, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.Long,
    );
  });

  it('should return OutOfRange for range beyond long', () => {
    expect(getRangeBracket(16, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.OutOfRange,
    );
  });

  it('should handle different weapon range brackets', () => {
    // LRM example: short 7, medium 14, long 21
    expect(getRangeBracket(7, 7, 14, 21)).toBe(RangeBracket.Short);
    expect(getRangeBracket(14, 7, 14, 21)).toBe(RangeBracket.Medium);
    expect(getRangeBracket(21, 7, 14, 21)).toBe(RangeBracket.Long);
    expect(getRangeBracket(22, 7, 14, 21)).toBe(RangeBracket.OutOfRange);
  });

  it('should return Extreme for range within extreme bracket', () => {
    const extremeRange = 30;
    expect(
      getRangeBracket(16, shortRange, mediumRange, longRange, extremeRange),
    ).toBe(RangeBracket.Extreme);
  });

  it('should return Extreme for range equal to extreme range', () => {
    const extremeRange = 30;
    expect(
      getRangeBracket(30, shortRange, mediumRange, longRange, extremeRange),
    ).toBe(RangeBracket.Extreme);
  });

  it('should return OutOfRange for range beyond extreme', () => {
    const extremeRange = 30;
    expect(
      getRangeBracket(31, shortRange, mediumRange, longRange, extremeRange),
    ).toBe(RangeBracket.OutOfRange);
  });

  it('should return OutOfRange when extreme range not provided', () => {
    expect(getRangeBracket(16, shortRange, mediumRange, longRange)).toBe(
      RangeBracket.OutOfRange,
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

// =============================================================================
// Attacker movement
// =============================================================================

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
