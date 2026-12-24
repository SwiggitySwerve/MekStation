/** Figures shown for a pilot and unit together. */

/**
 * Calculate armor coverage percentage.
 *
 * @param totalArmor - Current total armor
 * @param maxArmor - Maximum possible armor
 * @returns Percentage (0-100)
 */
export function calculateArmorPercentage(
  totalArmor: number,
  maxArmor: number,
): number {
  if (maxArmor <= 0) return 0;
  return Math.round((totalArmor / maxArmor) * 100);
}
