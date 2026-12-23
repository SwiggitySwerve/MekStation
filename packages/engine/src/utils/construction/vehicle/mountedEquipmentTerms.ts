/**
 * Combat-vehicle (`TestTank`) mounted-equipment term classification and summation.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:149-150`: combat `Tank` and `VTOL` dispatch to `TestTank`.
 * - `Mounted.java:272-280`, `Entity.java:5105-5134`: mounts partition into
 *   `WeaponMounted` (`WeaponType`), `AmmoMounted` (`AmmoType`), and `MiscMounted` (`MiscType`).
 * - `TestEntity.java:627-668`: `getWeightMiscEquip()` sums `getMisc()` excluding
 *   structure/armor/heat-sink misc flags (`TestTank` inherits `includeMiscEquip -> true`).
 * - `TestEntity.java:716-725`: `getWeightWeapon()` sums `getTotalWeaponList()`.
 * - `TestEntity.java:753-770`: `getWeightAmmo()` sums `getAmmo()`.
 * - `TestEntity.java:2065-2067`: `getArmoredComponentWeight()` returns `0` (`TestTank` does not override).
 */
import type { IEquipmentItem } from '@/types/equipment';

import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import {
  isExcludedTestEntityMiscEquip,
  isNativeMegaMekMiscAmmoId,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';
import { computeTurretEquipmentWeight } from './equipmentMounts';

/**
 * Sum resolved mount masses using the existing vehicle mount summation owner,
 * returning `null` if any mount mass is unknown or the sum overflows.
 */
export function sumMountedWeights(
  group: readonly { readonly weight: number | null }[],
  label: string,
  issues: string[],
): number | null {
  const resolved: Array<{ isTurretMounted: boolean; weight: number }> = [];
  for (const mount of group) {
    if (mount.weight === null) return null;
    resolved.push({ isTurretMounted: true, weight: mount.weight });
  }
  const result = computeTurretEquipmentWeight(resolved);
  if (Number.isFinite(result)) return result;
  issues.push(`${label}: summed mass is nonfinite`);
  return null;
}

export type TestTankMountKind =
  | 'weapon'
  | 'ammo'
  | 'miscEquipment'
  | 'excludedMisc'
  | 'unknown';

export interface TestTankMountedEquipmentTerms {
  /** Raw `TestEntity.getWeightWeapon()` sum (`TestEntity.java:716-725`), or `null` when unknown. */
  weapons: number | null;
  /** Raw `TestEntity.getWeightAmmo()` sum (`TestEntity.java:753-770`), or `null` when unknown. */
  ammo: number | null;
  /** Raw `TestEntity.getWeightMiscEquip()` sum (`TestEntity.java:631-668`), or `null` when unknown. */
  miscEquipment: number | null;
  /** Raw `TestEntity.getArmoredComponentWeight()` (`TestEntity.java:2065-2067`: always `0` on `TestTank`). */
  armoredComponents: number | null;
}

export function classifyTestTankMount(
  item: Pick<IEquipmentItem, 'id' | 'category'> | undefined,
  isExplicitAmmo: boolean,
): TestTankMountKind {
  if (item === undefined) {
    return isExplicitAmmo ? 'ammo' : 'unknown';
  }
  // Legacy resolvers can supply only a mass. A valid mass still contributes
  // to the turret, but cannot identify a native Java equipment class.
  if (!item.id || !item.category) return 'unknown';
  if (
    item.category === EquipmentCategory.AMMUNITION ||
    isNativeMegaMekMiscAmmoId(item.id)
  ) {
    return 'ammo';
  }
  if (isExplicitAmmo) {
    return 'unknown';
  }
  if (isNativeMegaMekWeaponMount(item)) {
    return 'weapon';
  }
  if (isExcludedTestEntityMiscEquip(item)) {
    return 'excludedMisc';
  }
  return 'miscEquipment';
}

/**
 * Compute the four disaggregated `TestTank` `mountedEquipment` terms directly
 * from the mounts already resolved and weighed by the mount pricing owner.
 */
export function computeTestTankMountedTerms(
  mounts: readonly {
    readonly item: Pick<IEquipmentItem, 'id' | 'category'> | undefined;
    readonly isExplicitAmmo: boolean;
    readonly weight: number | null;
  }[],
  issues: string[],
): TestTankMountedEquipmentTerms {
  const weaponMounts: Array<{ weight: number | null }> = [];
  const ammoMounts: Array<{ weight: number | null }> = [];
  const miscMounts: Array<{ weight: number | null }> = [];
  let hasUnknownKind = false;

  for (const mount of mounts) {
    const kind = classifyTestTankMount(mount.item, mount.isExplicitAmmo);
    switch (kind) {
      case 'weapon':
        weaponMounts.push(mount);
        break;
      case 'ammo':
        ammoMounts.push(mount);
        break;
      case 'miscEquipment':
        miscMounts.push(mount);
        break;
      case 'excludedMisc':
        break;
      case 'unknown':
        hasUnknownKind = true;
        break;
    }
  }

  if (hasUnknownKind) {
    return {
      weapons: null,
      ammo: null,
      miscEquipment: null,
      armoredComponents: 0,
    };
  }

  return {
    weapons: sumMountedWeights(weaponMounts, 'Weapons', issues),
    ammo: sumMountedWeights(ammoMounts, 'Ammunition', issues),
    miscEquipment: sumMountedWeights(miscMounts, 'Misc equipment', issues),
    armoredComponents: 0,
  };
}
