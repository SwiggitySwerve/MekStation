/**
 * Targeting and defensive quirk modifiers.
 */

import { RangeBracket } from '@/types/gameplay';
import { IToHitModifierDetail } from '@/types/gameplay';

import type { VariableRangeMode } from './types';

import { UNIT_QUIRK_IDS, hasQuirk } from './catalog';

/**
 * MegaMek 48fcb2f64 ComputeAbilityMods.java:64-68. The shared airborne
 * owner supplies isAirborneVTOLorWIGE OR isAirborne; do not derive it here.
 */
export function calculateAntiAirQuirkModifier(
  unitQuirks: readonly string[],
  targetIsAirborne: boolean | undefined,
): IToHitModifierDetail | null {
  if (
    targetIsAirborne !== true ||
    !hasQuirk(unitQuirks, UNIT_QUIRK_IDS.ANTI_AIR)
  )
    return null;
  return {
    name: 'Anti-Air Targeting',
    value: -2,
    source: 'quirk',
    description: 'Anti-Air Targeting against an airborne unit: -2',
  };
}

/**
 * Improved Targeting: -1 at specified range bracket.
 * Poor Targeting: +1 at specified range bracket.
 */
export function calculateTargetingQuirkModifier(
  unitQuirks: readonly string[],
  rangeBracket: RangeBracket,
): IToHitModifierDetail | null {
  let modifier = 0;

  // Improved Targeting
  if (
    rangeBracket === RangeBracket.Short &&
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT)
  ) {
    modifier -= 1;
  }
  if (
    rangeBracket === RangeBracket.Medium &&
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.IMPROVED_TARGETING_MEDIUM)
  ) {
    modifier -= 1;
  }
  if (
    rangeBracket === RangeBracket.Long &&
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.IMPROVED_TARGETING_LONG)
  ) {
    modifier -= 1;
  }

  // Poor Targeting
  if (
    rangeBracket === RangeBracket.Short &&
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.POOR_TARGETING_SHORT)
  ) {
    modifier += 1;
  }
  if (
    rangeBracket === RangeBracket.Medium &&
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.POOR_TARGETING_MEDIUM)
  ) {
    modifier += 1;
  }
  if (
    rangeBracket === RangeBracket.Long &&
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.POOR_TARGETING_LONG)
  ) {
    modifier += 1;
  }

  if (modifier === 0) return null;

  const sign = modifier > 0 ? '+' : '';
  return {
    name: modifier < 0 ? 'Improved Targeting' : 'Poor Targeting',
    value: modifier,
    source: 'quirk',
    description: `${modifier < 0 ? 'Improved' : 'Poor'} Targeting (${rangeBracket}): ${sign}${modifier}`,
  };
}

/**
 * Variable Range Targeting: 1 better at the range it is set to and 1 worse at
 * the other end; long until ordered otherwise (MegaMek 48fcb2f64
 * VariableRangeTargetingMode.java, Entity.java:12792).
 */
export function calculateVariableRangeModifier(
  unitQuirks: readonly string[],
  rangeBracket: RangeBracket,
  mode: VariableRangeMode = 'long',
): IToHitModifierDetail | null {
  if (
    !hasQuirk(unitQuirks, UNIT_QUIRK_IDS.VARIABLE_RANGE_TARGETING) ||
    (rangeBracket !== RangeBracket.Short && rangeBracket !== RangeBracket.Long)
  )
    return null;
  const value =
    (rangeBracket === RangeBracket.Long) === (mode === 'long') ? -1 : 1;
  const name = `Variable Range Targeting (${mode === 'long' ? 'Long' : 'Short'})`;
  return {
    name,
    value,
    source: 'quirk',
    description: `${name} at ${rangeBracket} range: ${value > 0 ? '+' : ''}${value}`,
  };
}

/**
 * True for a Low Profile unit. The quirk gives no to-hit modifier: MegaMek
 * 48fcb2f64 reads it only to turn a narrow hit into a glancing blow
 * (WeaponHandler.java:2445).
 */
export function hasLowProfile(unitQuirks: readonly string[]): boolean {
  return hasQuirk(unitQuirks, UNIT_QUIRK_IDS.LOW_PROFILE);
}

/**
 * The Low Profile glancing roll band: the final attack roll exactly meets the
 * target number or exceeds it by one (MegaMek 48fcb2f64
 * WeaponHandler.java:2445-2449). Missing or non-finite values never qualify.
 */
export function isLowProfileGlancingRoll(
  attackRoll: number | undefined,
  toHitNumber: number | undefined,
): boolean {
  if (attackRoll === undefined || toHitNumber === undefined) return false;
  if (!Number.isFinite(attackRoll) || !Number.isFinite(toHitNumber)) {
    return false;
  }

  return attackRoll === toHitNumber || attackRoll === toHitNumber + 1;
}

/**
 * Low Profile glancing blows apply when the target has the quirk and the
 * attack roll falls in the glancing band above. This is separate from
 * MekStation's legacy local +1 to-hit helper above.
 */
export function isLowProfileGlancingBlow(
  targetQuirks: readonly string[] | undefined,
  attackRoll: number,
  toHitNumber: number,
): boolean {
  if (!hasQuirk(targetQuirks ?? [], UNIT_QUIRK_IDS.LOW_PROFILE)) return false;
  return isLowProfileGlancingRoll(attackRoll, toHitNumber);
}

export function applyLowProfileGlancingDamage(damage: number): number {
  return Math.floor(damage / 2);
}

const GLANCING_CRITICAL_HIT_MODIFIER = -2;

/**
 * Low Profile glancing effects on one resolved hit (MegaMek 48fcb2f64).
 * Damage that came from a missile count (cluster table, Streak, AMS) already
 * took the -4 cluster shift (WeaponHandler.java:2345-2347) and is not halved
 * (MissileWeaponHandler.java:308-319, StreakHandler.java:80-89). Other
 * weapons halve, rounding down (WeaponHandler.java:1403, :2408-2418). The
 * same damage is what partial cover absorbs (:1645, :1627 -> :1716). The
 * critical-hit -2 applies to every weapon (:1758-1760).
 */
export function resolveLowProfileGlancingHit(options: {
  readonly targetQuirks: readonly string[] | undefined;
  readonly attackRoll: number;
  readonly toHitNumber: number;
  readonly damage: number;
  readonly projectileResolved: boolean;
}): { readonly damage: number; readonly criticalHitModifier: number } {
  const { attackRoll, damage, projectileResolved, targetQuirks, toHitNumber } =
    options;
  if (!isLowProfileGlancingBlow(targetQuirks, attackRoll, toHitNumber)) {
    return { damage, criticalHitModifier: 0 };
  }
  return {
    damage: projectileResolved ? damage : applyLowProfileGlancingDamage(damage),
    criticalHitModifier: GLANCING_CRITICAL_HIT_MODIFIER,
  };
}

export function getLowProfileGlancingCriticalHitModifier(
  targetQuirks: readonly string[] | undefined,
  attackRoll: number,
  toHitNumber: number,
): number {
  return isLowProfileGlancingBlow(targetQuirks, attackRoll, toHitNumber)
    ? GLANCING_CRITICAL_HIT_MODIFIER
    : 0;
}
