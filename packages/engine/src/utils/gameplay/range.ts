/**
 * Range Calculations
 * Calculate range between units and determine range brackets.
 */

import {
  type IHexCoordinate,
  RangeBracket,
  RANGE_BRACKET_DEFINITIONS,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { hexDistance } from './hexMath';

// =============================================================================
// Range Bracket Determination
// =============================================================================

/**
 * Determine the range bracket for a given distance.
 */
export function getRangeBracket(distance: number): RangeBracket {
  if (distance <= RANGE_BRACKET_DEFINITIONS[RangeBracket.Short].max) {
    return RangeBracket.Short;
  }
  if (distance <= RANGE_BRACKET_DEFINITIONS[RangeBracket.Medium].max) {
    return RangeBracket.Medium;
  }
  if (distance <= RANGE_BRACKET_DEFINITIONS[RangeBracket.Long].max) {
    return RangeBracket.Long;
  }
  return RangeBracket.Extreme;
}

/**
 * Get the to-hit modifier for a range bracket.
 */
export function getRangeModifier(bracket: RangeBracket): number {
  return RANGE_BRACKET_DEFINITIONS[bracket].modifier;
}

// =============================================================================
// Weapon Range Checking
// =============================================================================

/**
 * Weapon range profile.
 */
export interface IWeaponRangeProfile {
  /** Short range (brackets 0-3 hexes) */
  readonly short: number;
  /** Medium range (brackets 4-6 hexes, or weapon-specific) */
  readonly medium: number;
  /** Long range (brackets 7-15 hexes, or weapon-specific) */
  readonly long: number;
  /** Extreme range (optional, 16+ hexes) */
  readonly extreme?: number;
  /** Minimum range (some weapons have penalty at close range) */
  readonly minimum?: number;
}

interface IWeaponRangeLimits {
  readonly shortRange: number;
  readonly mediumRange: number;
  readonly longRange: number;
  readonly extremeRange?: number;
  readonly minRange?: number;
}

/** Adapt a mounted weapon, declaration or forecast to the shared range profile. */
export function weaponRangeProfile(
  weapon: IWeaponRangeLimits,
  minimum = weapon.minRange,
): IWeaponRangeProfile {
  return {
    short: weapon.shortRange,
    medium: weapon.mediumRange,
    long: weapon.longRange,
    ...(weapon.extremeRange !== undefined
      ? { extreme: weapon.extremeRange }
      : {}),
    ...(minimum !== undefined && minimum > 0 ? { minimum } : {}),
  };
}

export function rangeBracketForLimits(
  range: number,
  shortRange: number,
  mediumRange: number,
  longRange: number,
  extremeRange?: number,
): RangeBracket {
  if (range <= shortRange) return RangeBracket.Short;
  if (range <= mediumRange) return RangeBracket.Medium;
  if (range <= longRange) return RangeBracket.Long;
  if (extremeRange !== undefined && range <= extremeRange) {
    return RangeBracket.Extreme;
  }
  return RangeBracket.OutOfRange;
}

/** Range bracket ordering (lower index = better/closer) */
const BRACKET_ORDER: readonly RangeBracket[] = [
  RangeBracket.Short,
  RangeBracket.Medium,
  RangeBracket.Long,
  RangeBracket.Extreme,
  RangeBracket.OutOfRange,
];

export function nextBracketOut(bracket: RangeBracket): RangeBracket {
  const index = BRACKET_ORDER.indexOf(bracket);
  return itemAt(BRACKET_ORDER, Math.min(index + 1, BRACKET_ORDER.length - 1));
}

/**
 * Returns true if `a` is a strictly better (closer) range bracket than `b`.
 */
export function isBetterBracket(a: RangeBracket, b: RangeBracket): boolean {
  return BRACKET_ORDER.indexOf(a) < BRACKET_ORDER.indexOf(b);
}

export function bestRangeBracket(
  brackets: readonly RangeBracket[],
): RangeBracket {
  return brackets.reduce<RangeBracket>(
    (best, current) => (isBetterBracket(current, best) ? current : best),
    RangeBracket.OutOfRange,
  );
}

/**
 * Get the range bracket for a weapon at a specific distance.
 * Uses weapon-specific ranges rather than standard brackets.
 */
export function getWeaponRangeBracket(
  distance: number,
  rangeProfile: IWeaponRangeProfile,
): RangeBracket {
  return rangeBracketForLimits(
    distance,
    rangeProfile.short,
    rangeProfile.medium,
    rangeProfile.long,
    rangeProfile.extreme || undefined,
  );
}

/**
 * Get the minimum range penalty for a weapon.
 * Some weapons (like LRMs) have penalties at close range.
 */
export function getMinimumRangePenalty(
  distance: number,
  rangeProfile: Partial<IWeaponRangeProfile>,
): number {
  const minRange = rangeProfile.minimum ?? 0;

  if (minRange === 0 || distance > minRange) {
    return 0;
  }

  // Penalty is (minimum range - distance + 1)
  // e.g., min range 6, at range 3 = +4 penalty
  return minRange - distance + 1;
}

/**
 * Strictest minimum range in effect across a declared volley.
 *
 * Audit B-6 (W1.2): single source of truth shared by the tactical-map
 * projection (`minimumRangeForWeapons`) and the engine commit path
 * (`declareAttack`) so both sides feed `calculateToHit` the same minimum.
 * Per MegaMek 48fcb2f64 Compute.java:1669-1674 a weapon's minimum is in effect when
 * `minRange > 0 && distance <= minRange` (the +1 applies AT exactly minimum
 * range) and only for ground-to-ground attacks — callers pass that gate via
 * `minimumRangeApplies`. Across a volley the strictest in-effect minimum
 * wins, matching the projection's hex-level `minimumRangePenalty` display.
 */
export function strictestApplicableMinimumRange(
  minimumRanges: readonly (number | undefined)[],
  distance: number,
  minimumRangeApplies = true,
): number {
  if (!minimumRangeApplies) return 0;
  return minimumRanges.reduce<number>((strictest, minimum) => {
    const value = minimum ?? 0;
    // Inclusive comparison: at exactly minimum range the penalty is +1.
    return value > 0 && distance <= value
      ? Math.max(strictest, value)
      : strictest;
  }, 0);
}

// =============================================================================
// Range Helpers
// =============================================================================

/**
 * Check if two positions are adjacent (distance 1).
 */
export function isAdjacent(a: IHexCoordinate, b: IHexCoordinate): boolean {
  return hexDistance(a, b) === 1;
}
