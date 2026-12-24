import type { CASEProtectionLevel } from './types';

/**
 * The `config.optionalRules` id of the house rule that caps an explosion
 * inside a 'Mech. Without it Total Warfare applies: the full damage spreads
 * inward and wounds the pilot twice.
 */
export const CAPPED_AMMO_EXPLOSIONS = 'capped_ammo_explosions';

export function explosionsAreCapped(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CAPPED_AMMO_EXPLOSIONS) ?? false;
}

/** The most an explosion does to structure (CoreRulesExplosions.java:67). */
export function cappedExplosionDamage(
  damage: number,
  caseProtection: CASEProtectionLevel,
): number {
  const cap = { none: 20, case: 10, case_ii: 1 }[caseProtection];
  return Math.min(damage, cap);
}

/** What the explosion event says of the house rule; nothing without it. */
export function cappedExplosionField(
  optionalRules: readonly string[] | undefined,
  damage: number,
  caseProtection: CASEProtectionLevel,
): { readonly reducedTo?: number } {
  return explosionsAreCapped(optionalRules)
    ? { reducedTo: cappedExplosionDamage(damage, caseProtection) }
    : {};
}
