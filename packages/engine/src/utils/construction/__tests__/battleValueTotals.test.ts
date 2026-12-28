/**
 * Total BV calculation invariants: {@link calculateBaseBV} sums defensive and
 * offensive BV, applies the cockpit modifier and rounds the composite figure.
 * These tests pin down the cockpit modifier table and that rounding.
 */

import { calculateDefensiveBV } from '../battleValueDefensive';
import { calculateBaseBV, getCockpitModifier } from '../battleValueTotals';

describe('getCockpitModifier (load-bearing constants)', () => {
  it('returns 1.0 for standard cockpit (default)', () => {
    expect(getCockpitModifier()).toBe(1.0);
    expect(getCockpitModifier('standard')).toBe(1.0);
  });

  it('returns 0.95 for small / torso-mounted / drone-OS / SCC', () => {
    // Per MegaMek BVCalculator: these all share the 0.95 modifier.
    expect(getCockpitModifier('small')).toBe(0.95);
    expect(getCockpitModifier('torso-mounted')).toBe(0.95);
    expect(getCockpitModifier('drone-operating-system')).toBe(0.95);
    expect(getCockpitModifier('small-command-console')).toBe(0.95);
  });

  it('returns 1.3 for interface cockpit', () => {
    expect(getCockpitModifier('interface')).toBe(1.3);
  });

  it('returns 1.0 for unknown / command-console (no MegaMek BV penalty)', () => {
    expect(getCockpitModifier('command-console')).toBe(1.0);
  });
});

describe('calculateBaseBV — composition + rounding', () => {
  it('rounds the combined defensive and offensive figure', () => {
    expect(calculateBaseBV(474, 25.4)).toBe(499);
    expect(calculateBaseBV(474, 25.5)).toBe(500);
  });

  it('applies cockpit modifier to the combined defensive+offensive base', () => {
    expect(calculateBaseBV(474, 26, [getCockpitModifier('small')])).toBe(475);
  });
});

describe('calculateDefensiveBV — inputs that move the total', () => {
  const base = {
    totalArmorPoints: 100,
    totalStructurePoints: 80,
    tonnage: 50,
    runMP: 6,
    jumpMP: 0,
  };
  const defensive = (
    change: Partial<typeof base & { explosivePenalties: number }>,
  ) => calculateDefensiveBV({ ...base, ...change }).totalDefensiveBV;

  it('higher armor → higher BV (monotonic in armor points)', () => {
    expect(defensive({ totalArmorPoints: 50 })).toBe(324);
    expect(defensive({})).toBe(474);
    expect(defensive({ totalArmorPoints: 200 })).toBe(774);
  });

  it('higher run MP increases the defensive factor', () => {
    expect(defensive({ runMP: 4 })).toBeCloseTo(434.5, 6);
    expect(defensive({ runMP: 9 })).toBe(513.5);
  });

  it('explosive penalties reduce defensive base BV', () => {
    // base = 250 + 120 + 25 - 50 = 345; ×1.2 = 414
    expect(defensive({ explosivePenalties: 50 })).toBe(414);
  });
});
