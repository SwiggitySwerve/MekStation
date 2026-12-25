import { describe, expect, it } from '@jest/globals';

import {
  MovementType,
  RangeBracket,
  calculateToHit,
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

// =============================================================================
// Integration Tests
// =============================================================================

describe('Integration: Full to-hit calculations', () => {
  it('should calculate typical medium laser shot', () => {
    const attacker = createTestAttackerState({ gunnery: 4 });
    const target = createTestTargetState({
      movementType: MovementType.Walk,
      hexesMoved: 4,
    });
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);

    // Gunnery 4 + TMM 1 (4 hexes → bracket 3-4 = +1) = 5
    expect(result.finalToHit).toBe(5);
    expect(result.probability).toBeCloseTo(30 / 36, 2);
  });

  it('should calculate difficult LRM shot', () => {
    const attacker = createTestAttackerState({
      gunnery: 4,
      movementType: MovementType.Walk,
      heat: 6,
    });
    const target = createTestTargetState({
      movementType: MovementType.Run,
      hexesMoved: 8,
    });
    const result = calculateToHit(attacker, target, RangeBracket.Medium, 10, 6);

    // Gunnery 4 + Medium 2 + Walk 1 + TMM 3 (8 hexes → bracket 7-9 = +3) + Heat 0 (@6) + MinRange 0 = 10
    expect(result.finalToHit).toBe(10);
    expect(result.probability).toBeCloseTo(6 / 36, 2);
  });

  it('should calculate shot against prone immobile target', () => {
    const attacker = createTestAttackerState({ gunnery: 4 });
    const target = createTestTargetState({
      prone: true,
      immobile: true,
    });
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);

    // Gunnery 4 + Prone at range +1 + Immobile -4 = 1
    expect(result.finalToHit).toBe(1);
    expect(result.probability).toBe(1.0);
  });

  it('should calculate impossible shot', () => {
    const attacker = createTestAttackerState({
      gunnery: 6,
      movementType: MovementType.Jump,
      heat: 15,
    });
    const target = createTestTargetState({
      movementType: MovementType.Jump,
      hexesMoved: 12,
      partialCover: true,
    });
    const result = calculateToHit(attacker, target, RangeBracket.Long, 12);

    // Should be impossible
    expect(result.impossible).toBe(true);
    expect(result.probability).toBe(0);
    expect(result.finalToHit).toBe(13);
  });

  it('should calculate minimum range penalty correctly', () => {
    // LRM at point blank range
    const attacker = createTestAttackerState({ gunnery: 4 });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 1, 6);

    // Gunnery 4 + MinRange penalty 6 = 10
    expect(result.finalToHit).toBe(10);
  });
});
