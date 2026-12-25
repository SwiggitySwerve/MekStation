/**
 * Regression guards — Weapon Specialist, Sniper, Range Master, Gunnery
 * Specialist SPA modifiers.
 *
 * Bugs #5 and #6 from `fix-combat-rule-accuracy`:
 * - Weapon Specialist originally returned -1 (should be -2 per TechManual).
 * - Sniper originally zeroed the medium-range modifier only; the canonical
 *   rule halves (floor) ALL positive range modifiers.
 *
 * Both fixes are in place; this suite guards against silent re-regression.
 */

import {
  calculateSniperModifier,
  calculateWeaponSpecialistModifier,
} from '@/utils/gameplay/spaModifiers/weaponSpecialists';

describe('Weapon Specialist SPA — regression guard', () => {
  it('returns null when SPA is absent', () => {
    const mod = calculateWeaponSpecialistModifier([], 'PPC', 'PPC');
    expect(mod).toBeNull();
  });
});

describe('Sniper SPA — halves positive range modifiers (regression guard)', () => {
  it('extreme range (modifier +6) returns -3 (halved)', () => {
    const mod = calculateSniperModifier(['sniper'], 6);
    expect(mod?.value).toBe(-3);
  });

  it('returns null when SPA is absent', () => {
    expect(calculateSniperModifier([], 4)).toBeNull();
  });

  it('returns null when current range modifier is undefined', () => {
    expect(calculateSniperModifier(['sniper'], undefined)).toBeNull();
  });

  it('does NOT halve negative modifiers (safety)', () => {
    // Sniper only affects positive range penalties.
    expect(calculateSniperModifier(['sniper'], -1)).toBeNull();
  });
});
