/**
 * Heat Management
 *
 * TSM activation and the heat movement penalty.
 *
 * This module defines no heat-threshold table of its own:
 * `packages/engine/src/constants/heat.ts` is the single source of truth.
 */

import { getHeatMovementPenalty as canonicalHeatMovementPenalty } from '@/constants/heat';

/**
 * TSM (Triple Strength Myomer) activation threshold
 * At 9+ heat, TSM activates providing +2 Walk MP
 * Note: at 9 heat, there is also a -1 movement penalty from heat scale.
 */
export const TSM_ACTIVATION_THRESHOLD = 9;

/**
 * Check if TSM (Triple Strength Myomer) is active at given heat level.
 * @returns true if heat >= 9 (TSM activation threshold).
 */
export function isTSMActive(currentHeat: number): boolean {
  return currentHeat >= TSM_ACTIVATION_THRESHOLD;
}

/**
 * Get the heat-induced movement penalty as a positive integer representing
 * MP to subtract from walk/run. Re-exported from `constants/heat.ts` so
 * callers can import from either module and get the same answer.
 */
export function getHeatMovementPenalty(currentHeat: number): number {
  return canonicalHeatMovementPenalty(currentHeat);
}
