/**
 * Armor Ratio Constants
 *
 * Single source of truth for armor distribution ratios.
 * Based on BattleTech conventions: 75% front, 25% rear for torso locations.
 *
 * @module utils/armor/armorRatios
 */

/**
 * Standard front/rear armor distribution ratios for torso locations
 */
export const ARMOR_RATIOS = {
  /** Front armor ratio (75%) */
  FRONT: 0.75,
  /** Rear armor ratio (25%) */
  REAR: 0.25,
} as const;
