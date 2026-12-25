/**
 * Ability checks and flat bonuses read from a pilot's ability ids. The ability
 * catalog itself is `lib/spa`.
 */

import { hasSPA as hasCanonicalSPA } from './canonicalize';

export function hasSPA(abilities: readonly string[], spaId: string): boolean {
  // Delegate to the canonical resolver so callers can pass either the
  // legacy kebab-case id or the canonical snake_case id and still match.
  return hasCanonicalSPA(abilities, spaId);
}

export function getConsciousnessCheckModifier(
  abilities: readonly string[],
): number {
  return abilities.includes('pain_resistance') ||
    abilities.includes('pain-resistance')
    ? -1
    : 0;
}

export function getObliqueAttackerBonus(abilities: readonly string[]): number {
  return hasCanonicalSPA(abilities, 'oblique_attacker') ? -1 : 0;
}

export function getSharpshooterBonus(abilities: readonly string[]): number {
  // 'sharpshooter' is a System-B-only legacy alias; MegaMek source does not
  // validate it as a called-shot reducer.
  return abilities.includes('sharpshooter') ? -1 : 0;
}
