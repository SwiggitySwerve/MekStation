/**
 * Heat Management
 *
 * TSM activation.
 *
 * This module defines no heat-threshold table of its own:
 * `packages/engine/src/constants/heat.ts` is the single source of truth.
 */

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
