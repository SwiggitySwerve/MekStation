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
