/**
 * Tech Base Utilities
 *
 * Helper functions for determining tech base properties from string names.
 * Used across unit cards, badges, and displays.
 *
 * @example
 * ```typescript
 * import { getTechBaseLabel } from '@/utils/techBase';
 *
 * const label = getTechBaseLabel('Inner Sphere'); // 'IS'
 * ```
 */

/**
 * Check if a tech base name represents Inner Sphere technology
 */
export function isInnerSphere(techBaseName: string): boolean {
  const normalized = techBaseName.toLowerCase();
  return normalized.includes('inner sphere') || normalized === 'is';
}

/**
 * Check if a tech base name represents Clan technology
 */
export function isClan(techBaseName: string): boolean {
  return techBaseName.toLowerCase().includes('clan');
}

/**
 * Check if a tech base name represents Mixed technology
 */
export function isMixed(techBaseName: string): boolean {
  return techBaseName.toLowerCase().includes('mixed');
}

/**
 * Get a shortened display label for a tech base
 *
 * @param techBaseName - The tech base name (e.g., "Inner Sphere", "Clan", "Mixed")
 * @returns Short label: 'Clan', 'IS', or the original name for others
 */
export function getTechBaseLabel(techBaseName: string): string {
  if (isClan(techBaseName)) return 'Clan';
  if (isInnerSphere(techBaseName)) return 'IS';
  return techBaseName;
}

/**
 * True when the technology units state includes Inner Sphere and Clan, whether
 * across units or inside one Mixed unit.
 */
export function mixesStatedTechBases(stated: readonly string[]): boolean {
  const upper = stated.map((techBase) => techBase.toUpperCase());
  const has = (word: string) => upper.some((one) => one.includes(word));
  return has('MIXED') || (has('CLAN') && has('INNER'));
}
