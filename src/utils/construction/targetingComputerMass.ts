import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { isDirectFireBVWeapon } from './battleValueWeapons';
import { getMountedBVLinkType } from './equipmentBV/weaponLinks';

/**
 * MegaMek 48fcb2f64, WeaponType.java:2925–2926, MiscType.java:12532–12543.
 * Classify the mount before looking up the id. A bin can share its launcher's id.
 */
export function countsTowardTargetingComputer(
  equipmentId: string,
  category: EquipmentCategory,
): boolean {
  return (
    (isFireWeaponCategory(category) &&
      isDirectFireBVWeapon(equipmentId) &&
      !/taser/i.test(equipmentId)) ||
    (category !== EquipmentCategory.AMMUNITION &&
      getMountedBVLinkType(equipmentId) === 'risc')
  );
}

/** Mounted.java:2252–2253, MiscType.java:12539–12543. Count each installed
 * copy at its current weight, independently of placement or the source grid. */
export function targetingComputerBasis(
  equipment: readonly IMountedEquipmentInstance[],
): number {
  let tons = 0;
  for (const item of equipment) {
    if (countsTowardTargetingComputer(item.equipmentId, item.category)) {
      tons += item.weight;
    }
  }
  return tons;
}

/**
 * Single pure owner for Targeting Computer whole-ton ceiling.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - MiscType.java:614-616,12539-12544 (`RoundWeight.nextTon(relevant / (clan ? 5 : 4))`)
 * - RoundWeight.java:59-60,119-121,186-188 (gram-truncated whole-ton ceiling)
 */
export function targetingComputerTonnage(
  directFireWeaponTonnage: number,
  isClan: boolean,
): number {
  if (directFireWeaponTonnage <= 0) return 0;
  return ceilComponentTons(directFireWeaponTonnage / (isClan ? 5 : 4), 'ton');
}
