/**
 * To-Hit Forecast
 *
 * Per `add-attack-phase-ui` task 6: builds the per-weapon forecast
 * (final TN + modifier breakdown + 2d6 hit probability) the action
 * panel's "Preview Forecast" modal renders before commit.
 *
 * Pure derivation — no event emission, no state mutation. Callers
 * compose with `useGameplayStore.attackPlan` to feed weapon ids and
 * `calculateToHit` for the modifier-aware base TN.
 */

import type {
  IAttackerState,
  ITargetState,
  IToHitModifierDetail,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { RangeBracket } from '@/types/gameplay';

import type { IC3TargetingResult } from '../c3Network';
import type { IWeaponRangeProfile } from '../range';
import type { ISemiGuidedTagToHitContext } from './semiGuidedTagModifiers';

import {
  bestTwoOfThreeProbability,
  hasGunneryAptitude,
} from '../naturalAptitude';
import { protoSensorRangeBlocked } from '../protomech/sensorRestrictions';
import { getWeaponRangeBracket, weaponRangeProfile } from '../range';
import { calculateToHitWithC3Result } from './c3';
import { calculateToHit } from './calculate';

/**
 * 2d6 probability table — chance of rolling >= TN on 2d6.
 * Indexed by target number (2..12). TN <= 2 always hits (100%);
 * TN > 12 always misses (0%).
 */
export const TWO_D6_HIT_PROBABILITY: Record<number, number> = {
  2: 100,
  3: 97,
  4: 92,
  5: 83,
  6: 72,
  7: 58,
  8: 42,
  9: 28,
  10: 17,
  11: 8,
  12: 3,
};

/**
 * Per-weapon forecast row the modal renders.
 */
export interface IWeaponForecastRow {
  readonly weaponId: string;
  readonly weaponName: string;
  /** Final to-hit number after all modifiers */
  readonly finalToHit: number;
  /** Modifier breakdown (label + signed contribution) */
  readonly modifiers: readonly IToHitModifierDetail[];
  /** 2d6 probability of hitting at the final TN (0-100) */
  readonly hitProbability: number;
  /**
   * `true` if the weapon is out of range or otherwise unfireable
   * (rendered with the red "Out of range" indicator per task 4.3).
   */
  readonly outOfRange: boolean;
}

export interface IForecastInput {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly minRange: number;
  readonly shortRange: number;
  readonly mediumRange: number;
  readonly longRange: number;
  readonly extremeRange?: number;
}

export function weaponToForecastInput(weapon: IWeapon): IForecastInput {
  return {
    weaponId: weapon.id,
    weaponName: weapon.name,
    minRange: weapon.minRange,
    shortRange: weapon.shortRange,
    mediumRange: weapon.mediumRange,
    longRange: weapon.longRange,
    ...(weapon.extremeRange === undefined
      ? {}
      : { extremeRange: weapon.extremeRange }),
  };
}

export interface IToHitForecastOptions {
  readonly rules?: import('@/types/gameplay/HouseRules').RangedRules;
  readonly c3Targeting?: (profile: IWeaponRangeProfile) => IC3TargetingResult;
  readonly attackerForWeapon?: (weapon: IForecastInput) => IAttackerState;
  readonly semiGuidedTagContext?:
    | ISemiGuidedTagToHitContext
    | ((weapon: IForecastInput) => ISemiGuidedTagToHitContext | undefined);
}

function semiGuidedTagContextForWeapon(
  options: IToHitForecastOptions,
  weapon: IForecastInput,
): ISemiGuidedTagToHitContext | undefined {
  if (typeof options.semiGuidedTagContext === 'function') {
    return options.semiGuidedTagContext(weapon);
  }

  return options.semiGuidedTagContext;
}

/**
 * Get the 2d6 hit probability (percentage 0-100) for a target number.
 * Out-of-bounds TNs cap at the limits.
 */
export function getTwoD6HitProbability(
  targetNumber: number,
  aptitude = false,
): number {
  if (aptitude)
    return Math.round(bestTwoOfThreeProbability(targetNumber) * 100);
  if (targetNumber <= 2) return 100;
  if (targetNumber >= 13) return 0;
  return TWO_D6_HIT_PROBABILITY[targetNumber] ?? 0;
}

/** Keep the picker and the forecast on the same direct bracket and C3 decision. */
export function forecastWeaponRange(
  attacker: IAttackerState | null | undefined,
  profile: IWeaponRangeProfile,
  distance: number,
  options?: IToHitForecastOptions,
  indirect = false,
): {
  readonly bracket: RangeBracket;
  readonly direct: RangeBracket;
  readonly c3Result?: IC3TargetingResult;
} {
  const direct = getWeaponRangeBracket(distance, profile);
  const benefit =
    direct === RangeBracket.OutOfRange ||
    indirect ||
    attacker?.indirectFire?.isIndirect
      ? undefined
      : options?.c3Targeting?.(profile);
  const c3Result = benefit?.benefitApplied ? benefit : undefined;
  const bracket =
    attacker && protoSensorRangeBlocked(attacker, direct, !!c3Result)
      ? RangeBracket.OutOfRange
      : (c3Result?.bestBracket ?? direct);
  return { bracket, direct, c3Result };
}

/**
 * Build the per-weapon forecast for an attacker firing each of
 * `weapons` at `target` from `range` hexes away. Out-of-range weapons
 * still appear in the forecast (so the modal can display the red
 * indicator) with `outOfRange: true` and `finalToHit: Infinity`.
 */
export function buildToHitForecast(
  attacker: IAttackerState,
  target: ITargetState,
  weapons: readonly IForecastInput[],
  range: number,
  options: IToHitForecastOptions = {},
): readonly IWeaponForecastRow[] {
  return weapons.map((weapon) => {
    // Rules that depend on the weapon read it from the shooter.
    const shooter = options.attackerForWeapon?.(weapon) ?? {
      ...attacker,
      weaponType: weapon.weaponName,
    };
    const tag = semiGuidedTagContextForWeapon(options, weapon);
    const { bracket, direct, c3Result } = forecastWeaponRange(
      shooter,
      weaponRangeProfile(weapon),
      range,
      options,
      tag?.isIndirectFire,
    );
    if (bracket === RangeBracket.OutOfRange) {
      return {
        weaponId: weapon.weaponId,
        weaponName: weapon.weaponName,
        finalToHit: Infinity,
        modifiers: [],
        hitProbability: 0,
        outOfRange: true,
      };
    }
    const input = {
      rules: options.rules,
      attacker: shooter,
      target,
      rangeBracket: direct,
      range,
      minRange: weapon.minRange,
      weaponId: weapon.weaponId,
      semiGuidedTagContext: tag,
    };
    const calc = c3Result
      ? calculateToHitWithC3Result(input, c3Result)
      : calculateToHit(input);
    return {
      weaponId: weapon.weaponId,
      weaponName: weapon.weaponName,
      finalToHit: calc.finalToHit,
      modifiers: calc.modifiers,
      hitProbability: getTwoD6HitProbability(
        calc.finalToHit,
        hasGunneryAptitude(shooter.abilities),
      ),
      outOfRange: false,
    };
  });
}

/**
 * Sum of expected hits across all weapons in the forecast (per task
 * 6.5: modal footer shows the overall expected hits count).
 * Out-of-range weapons contribute 0.
 */
export function expectedHitsTotal(
  forecast: readonly IWeaponForecastRow[],
): number {
  return forecast.reduce(
    (sum, row) => sum + (row.outOfRange ? 0 : row.hitProbability / 100),
    0,
  );
}
