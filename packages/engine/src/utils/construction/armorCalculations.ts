/**
 * Armor Calculations — Facade
 *
 * Re-exports all armor calculation modules.
 */

export * from './armorCalculations/index';

// Re-export getExpectedArmorCapacity from centralized location
export { getExpectedArmorCapacity } from '@/utils/armor/armorRatios';

// Re-export ARMOR_RATIOS constants
export { ARMOR_RATIOS } from '@/utils/armor/armorRatios';

/**
 * Standard front/rear armor distribution ratio
 * Based on BattleTech conventions: 75% front, 25% rear
 * @deprecated Use ARMOR_RATIOS from @/utils/armor/armorRatios instead
 */
export const FRONT_ARMOR_RATIO = 0.75;
export const REAR_ARMOR_RATIO = 0.25;
