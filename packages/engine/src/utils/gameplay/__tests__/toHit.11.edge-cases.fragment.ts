import { describe, expect, it } from '@jest/globals';

import type { IToHitModifierDetail } from './toHit.test-helpers';

import {
  RangeBracket,
  aggregateModifiers,
  calculateHeatModifier,
  calculateToHit,
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

// =============================================================================
// Edge Cases
// =============================================================================

describe('Edge cases', () => {
  it('should handle negative final to-hit', () => {
    const attacker = createTestAttackerState({ gunnery: 0 });
    const target = createTestTargetState({ immobile: true, prone: true });
    const result = calculateToHit(attacker, target, RangeBracket.Short, 5);

    // Gunnery 0 + Immobile -4 + Prone at range +1 = -3
    expect(result.finalToHit).toBe(-3);
    expect(result.probability).toBe(1.0);
    expect(result.impossible).toBe(false);
  });

  it('should handle exactly 12 to-hit (minimum success)', () => {
    const modifiers: IToHitModifierDetail[] = [
      { name: 'Total', value: 12, source: 'base' },
    ];
    const result = aggregateModifiers(modifiers);

    expect(result.finalToHit).toBe(12);
    expect(result.impossible).toBe(false);
    expect(result.probability).toBeCloseTo(1 / 36, 6);
  });

  it('should handle exactly 13 to-hit (impossible)', () => {
    const modifiers: IToHitModifierDetail[] = [
      { name: 'Total', value: 13, source: 'base' },
    ];
    const result = aggregateModifiers(modifiers);

    expect(result.finalToHit).toBe(13);
    expect(result.impossible).toBe(true);
    expect(result.probability).toBe(0);
  });

  it('should handle very high heat values', () => {
    const modifier = calculateHeatModifier(100);
    expect(modifier.value).toBe(4); // Max is +4 (canonical: +4@24+)
  });
});
