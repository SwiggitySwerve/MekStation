/**
 * Aerospace Structural Integrity invariants.
 *
 * Default SI = ceil(tonnage / 10).
 * Per-class hard maximum: ASF 20, CF 15, Small Craft 30.
 */

import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';

import { defaultSI, maxSI } from '../siCalculations';

describe('defaultSI (ceil(tonnage / 10))', () => {
  it('returns 1 for the smallest fighters (≤10 t)', () => {
    expect(defaultSI(10)).toBe(1);
    expect(defaultSI(5)).toBe(1);
  });

  it('rounds up to the next 10-t bucket', () => {
    expect(defaultSI(45)).toBe(5);
    expect(defaultSI(50)).toBe(5);
    expect(defaultSI(51)).toBe(6);
    expect(defaultSI(100)).toBe(10);
  });

  it('handles small craft tonnage range', () => {
    expect(defaultSI(150)).toBe(15);
    expect(defaultSI(200)).toBe(20);
  });
});

describe('maxSI (per-subtype hard cap)', () => {
  it('returns 20 for aerospace fighters', () => {
    expect(maxSI(AerospaceSubType.AEROSPACE_FIGHTER)).toBe(20);
  });

  it('returns 15 for conventional fighters', () => {
    expect(maxSI(AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(15);
  });

  it('returns 30 for small craft', () => {
    expect(maxSI(AerospaceSubType.SMALL_CRAFT)).toBe(30);
  });
});
