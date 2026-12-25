import { describe, expect, it } from '@jest/globals';

import {
  MovementType,
  RangeBracket,
  calculateAttackerMovementModifier,
  calculateTMM,
  getRangeModifierForBracket,
} from './toHit.test-helpers';

// =============================================================================
// getRangeModifierForBracket Tests
// =============================================================================

describe('getRangeModifierForBracket', () => {
  it('should return +0 for Short bracket', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.Short);
    expect(modifier.value).toBe(0);
  });

  it('should return +2 for Medium bracket', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.Medium);
    expect(modifier.value).toBe(2);
  });

  it('should return +4 for Long bracket', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.Long);
    expect(modifier.value).toBe(4);
  });

  it('should return +6 for Extreme bracket', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.Extreme);
    expect(modifier.value).toBe(6);
  });

  it('should return Infinity for OutOfRange bracket', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.OutOfRange);
    expect(modifier.value).toBe(Infinity);
  });

  it('should set source to "range"', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.Medium);
    expect(modifier.source).toBe('range');
  });
});

// =============================================================================
// calculateAttackerMovementModifier Tests
// =============================================================================

describe('calculateAttackerMovementModifier', () => {
  it('should return +0 for stationary', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Stationary);
    expect(modifier.value).toBe(0);
  });

  it('should return +1 for walking', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Walk);
    expect(modifier.value).toBe(1);
  });

  it('should return +2 for running', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Run);
    expect(modifier.value).toBe(2);
  });

  it('should return +2 for TacOps Evade', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Evade);
    expect(modifier.value).toBe(2);
  });

  it('should return +3 for jumping', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Jump);
    expect(modifier.value).toBe(3);
  });

  it('should set source to "attacker_movement"', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Walk);
    expect(modifier.source).toBe('attacker_movement');
  });

  it('should include movement type in description', () => {
    const modifier = calculateAttackerMovementModifier(MovementType.Jump);
    expect(modifier.description).toContain('jump');
  });
});

// =============================================================================
// calculateTMM Tests
// =============================================================================

describe('calculateTMM', () => {
  describe('stationary target', () => {
    it('should describe target as stationary', () => {
      const modifier = calculateTMM(MovementType.Stationary, 0);
      expect(modifier.description?.toLowerCase()).toContain('stationary');
    });
  });

  describe('jumping target', () => {
    it('should include "jumped" in description', () => {
      const modifier = calculateTMM(MovementType.Jump, 5);
      expect(modifier.description?.toLowerCase()).toContain('jump');
    });
  });

  it('should include hexes moved in description', () => {
    const modifier = calculateTMM(MovementType.Walk, 7);
    expect(modifier.description).toContain('7');
  });
});
