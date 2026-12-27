import { describe, expect, it } from '@jest/globals';

import {
  MovementType,
  RangeBracket,
  calculateAttackerMovementModifier,
  calculateTMM,
  getRangeModifierForBracket,
} from './toHit.test-helpers';

describe('getRangeModifierForBracket', () => {
  it.each([
    ['+0', 'Short', RangeBracket.Short, 0],
    ['+2', 'Medium', RangeBracket.Medium, 2],
    ['+4', 'Long', RangeBracket.Long, 4],
    ['+6', 'Extreme', RangeBracket.Extreme, 6],
    ['Infinity', 'OutOfRange', RangeBracket.OutOfRange, Infinity],
  ])('should return %s for %s bracket', (_penalty, _name, bracket, value) => {
    expect(getRangeModifierForBracket(bracket).value).toBe(value);
  });

  it('should set source to "range"', () => {
    const modifier = getRangeModifierForBracket(RangeBracket.Medium);
    expect(modifier.source).toBe('range');
  });
});

describe('calculateAttackerMovementModifier', () => {
  it.each([
    ['+0', 'stationary', MovementType.Stationary, 0],
    ['+1', 'walking', MovementType.Walk, 1],
    ['+2', 'running', MovementType.Run, 2],
    ['+2', 'TacOps Evade', MovementType.Evade, 2],
    ['+3', 'jumping', MovementType.Jump, 3],
  ])('should return %s for %s', (_penalty, _name, movement, value) => {
    expect(calculateAttackerMovementModifier(movement).value).toBe(value);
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
