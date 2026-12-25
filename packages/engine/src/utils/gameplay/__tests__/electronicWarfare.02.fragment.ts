import { RangeBracket } from '@/types/gameplay';

import {
  calculateStealthArmorModifier,
  STEALTH_ARMOR_MODIFIERS,
} from '../electronicWarfare';

// =============================================================================
// 14.1: ECM Bubble Tracking
// =============================================================================

describe('Stealth Armor', () => {
  it.each([
    [RangeBracket.Short, undefined],
    [RangeBracket.Medium, 1],
    [RangeBracket.Long, 2],
    [RangeBracket.Extreme, 2],
  ])('makes a shot at %s range harder by %s', (bracket, value) => {
    expect(calculateStealthArmorModifier(true, bracket, false)?.value).toBe(
      value,
    );
  });

  it('does nothing while it is off or against conventional infantry', () => {
    expect(
      calculateStealthArmorModifier(false, RangeBracket.Long, false),
    ).toBeNull();
    expect(
      calculateStealthArmorModifier(true, RangeBracket.Long, true),
    ).toBeNull();
  });

  it('stealth armor modifiers should match spec constants', () => {
    expect(STEALTH_ARMOR_MODIFIERS.short).toBe(0);
    expect(STEALTH_ARMOR_MODIFIERS.medium).toBe(1);
    expect(STEALTH_ARMOR_MODIFIERS.long).toBe(2);
  });
});
