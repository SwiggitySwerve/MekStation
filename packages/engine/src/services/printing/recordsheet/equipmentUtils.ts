/**
 * Equipment Utilities
 *
 * Helper functions for weapon lookup, damage calculation, and equipment classification.
 */

import {
  type IAmmunition,
  type IWeapon,
  WeaponCategory,
} from '@/types/equipment';
import { nativeIdentityId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import {
  isLegacyEquipmentId,
  resolveRegistryId,
  preferRegistryEquipment,
} from '@/utils/construction/equipmentBVCatalogData';
import { isFrameSlotSheetName } from '@/utils/equipment/frameSlots';

/**
 * Get damage type code based on weapon category
 * Format matches MegaMekLab output:
 * - [DE] = Direct Energy
 * - [DB] = Direct Ballistic
 * - [M,C,S] = Missile, Cluster, Salvo
 * - [AE] = Area Effect
 */
export function getDamageCode(category: WeaponCategory): string {
  switch (category) {
    case WeaponCategory.ENERGY:
      return '[DE]';
    case WeaponCategory.BALLISTIC:
      return '[DB]';
    case WeaponCategory.MISSILE:
      return '[M,C,S]'; // Missile, Cluster, Salvo
    case WeaponCategory.ARTILLERY:
      return '[AE]';
    case WeaponCategory.PHYSICAL:
      return '[P]';
    default:
      return '';
  }
}

/**
 * Format missile damage as "X/Msl" where X is damage per missile
 */
export function formatMissileDamage(
  weaponName: string,
  baseDamage: number | string,
): string {
  const name = weaponName.toLowerCase();

  // LRMs do 1 damage per missile
  if (name.includes('lrm')) {
    return '1/Msl';
  }
  // SRMs do 2 damage per missile
  if (name.includes('srm') || name.includes('streak srm')) {
    return '2/Msl';
  }
  // MRMs do 1 damage per missile
  if (name.includes('mrm')) {
    return '1/Msl';
  }
  // ATMs vary - default to 2/Msl
  if (name.includes('atm')) {
    return '2/Msl';
  }

  // Default: the catalog's own value, "1/missile" in the sheet's short form
  return String(baseDamage).replace(/\/missile$/i, '/Msl');
}

/**
 * Look up weapon data from the database by name or id
 */
export function lookupWeapon(
  weapons: readonly IWeapon[],
  name: string,
  id?: string,
  allowPartial = true,
): IWeapon | undefined {
  // First try exact id match
  if (id) {
    const byId = weapons.find((w) => w.id === id);
    if (byId) return byId;
  }

  // Imported records only enter through exact ids/owned Java aliases.
  const exact = resolveRegistryId(id ?? name) ?? resolveRegistryId(name);
  const imported = weapons.find((w) => w.id === exact);
  const identity = nativeIdentityId(id ?? '') ?? nativeIdentityId(name);
  if (identity)
    return preferRegistryEquipment(
      weapons.find((weapon) => weapon.id === identity),
      imported,
      id ?? name,
    );
  weapons = weapons.filter((w) => isLegacyEquipmentId(w.id));

  // Try exact name match
  const byName = weapons.find((w) => w.name === name);
  if (byName) return byName;

  // Try case-insensitive name match
  const lowerName = name.toLowerCase();
  const byLowerName = weapons.find((w) => w.name.toLowerCase() === lowerName);
  if (byLowerName) return byLowerName;

  if (!allowPartial) return imported;

  // Try partial match (weapon name contains the search name)
  const byPartial = weapons.find(
    (w) =>
      w.name.toLowerCase().includes(lowerName) ||
      lowerName.includes(w.name.toLowerCase()),
  );

  return preferRegistryEquipment(byPartial, imported, id ?? name);
}

/**
 * Shots per ton for a mounted ammo bin, as printed on the record sheet.
 * Only exact id or name matches count; a near-match could print a wrong shot
 * count, so an unknown bin returns undefined and the sheet shows a dash.
 */
export function lookupAmmoShots(
  ammunition: readonly IAmmunition[],
  name: string,
  id?: string,
): number | undefined {
  const lowerName = name.toLowerCase();
  const identity = nativeIdentityId(id ?? '') ?? nativeIdentityId(name);
  const match =
    (id ? ammunition.find((a) => a.id === id) : undefined) ??
    (identity ? ammunition.find((a) => a.id === identity) : undefined) ??
    ammunition.find(
      (a) => isLegacyEquipmentId(a.id) && a.name.toLowerCase() === lowerName,
    );
  const exact = resolveRegistryId(id ?? name) ?? resolveRegistryId(name);
  const imported = ammunition.find((a) => a.id === exact);
  return preferRegistryEquipment(match, imported, id ?? name)?.shotsPerTon;
}

/**
 * Check if equipment name represents an unhittable slot
 * Unhittables include: Endo Steel, Ferro-Fibrous, TSM, and other non-damageable slots
 */
export function isUnhittableEquipmentName(name: string): boolean {
  if (isFrameSlotSheetName(name)) return true;
  const lowerName = name.toLowerCase();

  // Endo Steel variants (internal structure)
  if (lowerName.includes('endo steel') || lowerName.includes('endo-steel')) {
    return true;
  }

  // Ferro-Fibrous variants (armor)
  if (lowerName.includes('ferro') || lowerName.includes('ferro-fibrous')) {
    return true;
  }

  // Triple Strength Myomer
  if (
    lowerName.includes('triple strength') ||
    lowerName.includes('tsm') ||
    (lowerName.includes('myomer') && !lowerName.includes('standard'))
  ) {
    return true;
  }

  // Stealth armor
  if (lowerName.includes('stealth')) {
    return true;
  }

  // Reactive/Reflective armor
  if (lowerName.includes('reactive') || lowerName.includes('reflective')) {
    return true;
  }

  // Blue Shield
  if (lowerName.includes('blue shield')) {
    return true;
  }

  return false;
}
