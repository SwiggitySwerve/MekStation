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
});
