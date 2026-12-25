import { describe, expect, it } from '@jest/globals';

import {
  RangeBracket,
  calculateHullDownModifier,
  calculateToHit,
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

// =============================================================================
// Hull-Down Position Tests
// =============================================================================

describe('calculateHullDownModifier', () => {
  it('should set source to terrain', () => {
    const mod = calculateHullDownModifier(true, true);
    expect(mod?.source).toBe('terrain');
  });

  it('should include hull-down description', () => {
    const mod = calculateHullDownModifier(true, true);
    expect(mod?.description).toContain('hull-down');
  });
});

describe('calculateToHit with hull-down modifier', () => {
  it('should replace terrain partial cover with hull-down', () => {
    const attacker = createTestAttackerState({ gunnery: 4 });
    const target = createTestTargetState({
      partialCover: true,
      hullDown: true,
    });
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);

    // Gunnery 4 + Hull-down +2 = 6 (normal partial cover suppressed)
    expect(result.finalToHit).toBe(6);
    expect(result.modifiers.some((m) => m.name === 'Hull-Down')).toBe(true);
    expect(result.modifiers.some((m) => m.name === 'Partial Cover')).toBe(
      false,
    );
  });
});
