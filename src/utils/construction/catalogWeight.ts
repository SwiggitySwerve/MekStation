import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';

import type { EquipmentCatalogEntry } from './equipmentBV/types';

/** Older entries name a formula. Converted entries can carry only a marker. */
export function isVariableCatalogWeight(
  entry: Pick<EquipmentCatalogEntry, 'variableEquipmentId' | 'special'>,
): boolean {
  return (
    entry.variableEquipmentId !== undefined ||
    entry.special?.some(
      (marker) =>
        marker === 'Variable weight' ||
        marker.startsWith('Java variable weight:'),
    ) === true
  );
}

/**
 * MegaMek 48fcb2f64, TestEntity.java:716-725, MiscType.java:715-720.
 * TAG and C3 masters count toward mounted weapon and fire control mass
 * even where the local catalog presents them as electronics.
 * TAGWeapon.java:55, ISC3M.java:52, ISC3MBS.java:52.
 */
const NATIVE_MEGAMEK_NON_FIRE_WEAPON_IDS: ReadonlySet<string> = new Set([
  'tag',
  'clan-tag',
  'light-tag',
  'clan-light-tag',
  'c3-master',
  'c3-boosted-master',
]);

export function isNativeMegaMekWeaponMount(item: {
  readonly id: string;
  readonly category: string;
}): boolean {
  return (
    isFireWeaponCategory(item.category) ||
    NATIVE_MEGAMEK_NON_FIRE_WEAPON_IDS.has(item.id)
  );
}
