/**
 * Weapon Specialist Abilities
 * Gunnery-focused SPA modifiers for weapon specialization and range mastery.
 */

import type { IToHitModifierDetail } from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';

import { hasSPA } from './canonicalize';

/**
 * Whether two names mean one weapon type, whatever the spelling: the picker's
 * "LRM-20", a saved "lrm_20" and the battle's "LRM 20 (Clan)". MegaMek gives
 * Inner Sphere and Clan weapons one name (ComputeAbilityMods.java:124).
 */
export function isSameWeaponType(left: string, right: string): boolean {
  const key = (name: string) =>
    name
      .toLowerCase()
      .replace('(clan)', '')
      .replace(/[^a-z0-9]/g, '');
  return key(left) === key(right);
}

/**
 * Weapon Specialist: -2 to-hit for designated weapon type.
 */
export function calculateWeaponSpecialistModifier(
  abilities: readonly string[],
  weaponType?: string,
  designatedWeaponType?: string,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'weapon_specialist')) return null;
  if (!weaponType || !designatedWeaponType) return null;
  if (!isSameWeaponType(weaponType, designatedWeaponType)) return null;

  return {
    name: 'Weapon Specialist',
    value: -2,
    source: 'spa',
    description: `Weapon Specialist (${designatedWeaponType}): -2`,
  };
}

/**
 * Gunnery Specialist: -1 for designated category, +1 for others.
 */
export function calculateGunnerySpecialistModifier(
  abilities: readonly string[],
  weaponCategory?: string,
  designatedCategory?: string,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'specialist')) return null;
  if (!weaponCategory || !designatedCategory) return null;
  // ComputeAbilityMods.java:128-149: other weapons are left alone.
  const category = weaponCategory.toLowerCase();
  if (!['energy', 'ballistic', 'missile'].includes(category)) return null;

  const isDesignated = category === designatedCategory.toLowerCase();
  return {
    name: 'Gunnery Specialist',
    value: isDesignated ? -1 : 1,
    source: 'spa',
    description: isDesignated
      ? `Gunnery Specialist (${designatedCategory}): -1`
      : `Gunnery Specialist (not ${designatedCategory}): +1`,
  };
}

/** The unofficial one-class specializations, by weapon category. */
const GUNNERY_CLASS_ABILITIES: Readonly<Record<string, string>> = {
  energy: 'gunnery_laser',
  missile: 'gunnery_missile',
  ballistic: 'gunnery_ballistic',
};

/**
 * -1 with the ability's class of weapon. This MegaMek revision has no such
 * option; the source is the catalog text (lib/spa/catalog/unofficialSPAs.ts).
 */
export function calculateGunneryClassModifier(
  abilities: readonly string[],
  weaponCategory?: string,
): IToHitModifierDetail | null {
  const category = weaponCategory?.toLowerCase() ?? '';
  const ability = GUNNERY_CLASS_ABILITIES[category];
  if (!ability || !hasSPA(abilities, ability)) return null;

  return {
    name: `Gunnery: ${category.charAt(0).toUpperCase()}${category.slice(1)}`,
    value: -1,
    source: 'spa',
    description: `${category} specialization: -1`,
  };
}

/** What short range costs a Range Master of each bracket. */
const RANGE_MASTER_SHORT: Partial<Record<RangeBracket, number>> = {
  [RangeBracket.Medium]: 2,
  [RangeBracket.Long]: 4,
  [RangeBracket.Extreme]: 6,
};

/**
 * Range Master: swaps the chosen medium, long or extreme range modifier with
 * short range's (Entity.java:12725-12815). Any other choice does nothing.
 */
export function calculateRangeMasterModifier(
  abilities: readonly string[],
  rangeBracket?: RangeBracket,
  designatedBracket?: RangeBracket,
  currentRangeModifier?: number,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'range_master')) return null;
  if (!rangeBracket || !designatedBracket) return null;
  const shortCost = RANGE_MASTER_SHORT[designatedBracket];
  if (shortCost === undefined || currentRangeModifier === undefined) {
    return null;
  }

  let value: number;
  if (rangeBracket === RangeBracket.Short) value = shortCost;
  else if (rangeBracket === designatedBracket) value = -currentRangeModifier;
  else return null;
  if (value === 0) return null;

  return {
    name: 'Range Master',
    value,
    source: 'spa',
    description: `Range Master (${designatedBracket}): swaps with short range`,
  };
}

/**
 * Sniper: halves all positive range modifiers (round down).
 * Returns a negative modifier equal to half the current range modifier.
 */
export function calculateSniperModifier(
  abilities: readonly string[],
  currentRangeModifier?: number,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'sniper')) return null;
  if (currentRangeModifier === undefined || currentRangeModifier <= 0)
    return null;

  const reduction = -Math.floor(currentRangeModifier / 2);
  if (reduction === 0) return null;

  return {
    name: 'Sniper',
    value: reduction,
    source: 'spa',
    description: `Sniper: halves range modifier (${currentRangeModifier} → ${currentRangeModifier + reduction})`,
  };
}
