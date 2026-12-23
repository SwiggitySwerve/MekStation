/**
 * Private ProtoMech Java weight-member classification and accumulation helper.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestEntity.java:627-668` (`getWeightMiscEquip`, `includeMiscEquip`)
 * - `TestEntity.java:716-725` (`getWeightWeapon`)
 * - `TestEntity.java:1011-1033` (`calculateWeightExact`)
 * - `TestEntity.java:2065-2067` (`getArmoredComponentWeight` = 0)
 * - `TestProtoMek.java:149-152` (`getWeightMisc` = 0)
 * - `TestProtoMek.java:240-243` (`getWeightCarryingSpace` = 0)
 * - `TestProtoMek.java:492-502` (`getWeightAmmo`)
 * - `TestProtoMek.java:504-507` (`getWeightPowerAmp` = 0)
 * - `Entity.java:5105-5139`, `Mounted.java:272-279`, `ArmorType.java:59`
 * - `ISBPod.java:43`, `ISMPod.java:49` (WeaponType stored under Miscellaneous)
 */
import type { EquipmentCatalogEntry } from '../equipmentBV/types';

import {
  isExcludedTestEntityMiscEquip,
  isNativeMegaMekMiscAmmoId,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';
import {
  isAmmunitionEquipmentId,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
} from '../equipmentBV/catalogLoader';

export type ProtoMountWeightCategory =
  | 'weapon'
  | 'ammo'
  | 'miscEquipment'
  | 'armor';

/**
 * Independently measured Java mounted-equipment and inherited-zero terms for
 * `TestProtoMek.calculateWeightExact`. A mount-fed term is `null` whenever a
 * mount belonging to it has unavailable weight, any active mount has a missing
 * or ambiguous Java weight class, or mounts were not evaluated.
 */
export interface ProtoMountedWeightTerms {
  /** `TestProtoMek.getWeightMisc` (`TestProtoMek.java:149-152`): always 0. */
  misc: number;
  /** `TestEntity.getWeightMiscEquip` (`TestEntity.java:631-668`). */
  miscEquipment: number | null;
  /** `TestEntity.getWeightWeapon` (`TestEntity.java:716-725`). */
  weapons: number | null;
  /** `TestProtoMek.getWeightAmmo` (`TestProtoMek.java:492-502`). */
  ammo: number | null;
  /** `TestProtoMek.getWeightPowerAmp` (`TestProtoMek.java:504-507`): always 0. */
  powerAmplifiers: number;
  /** `TestProtoMek.getWeightCarryingSpace` (`TestProtoMek.java:240-243`): always 0. */
  carryingSpace: number;
  /** `TestEntity.getArmoredComponentWeight` (`TestEntity.java:2065-2067`): always 0. */
  armoredComponents: number;
}

const INCLUDED_MISC_CATEGORIES: ReadonlySet<string> = new Set([
  'Active Probe',
  'C3 System',
  'Communications',
  'ECM',
  'Jump Jet',
  'Movement Enhancement',
  'Myomer',
  'Targeting',
]);

/**
 * Classify a catalog-resolved non-ProtoAmmo mount into its pinned Java weight
 * owner, or `null` when missing or ambiguous. Never falls back to `miscEquipment`.
 */
export function classifyProtoCatalogMount(
  lookupName: string,
  entry: EquipmentCatalogEntry | undefined,
): ProtoMountWeightCategory | null {
  if (!entry) return null;
  // Ammunition without a `getProtoAmmo` per-shot record cannot be certified as
  // ProtoMech per-shot `getWeightAmmo`, nor misclassified as weapon/misc.
  if (
    isAmmunitionEquipmentId(lookupName) ||
    isNativeMegaMekMiscAmmoId(entry.id) ||
    (!loadEquipmentCatalog().has(entry.id) &&
      loadAmmunitionCatalog().has(entry.id))
  ) {
    return null;
  }
  if (isNativeMegaMekWeaponMount(entry)) return 'weapon';
  if (isExcludedTestEntityMiscEquip(entry)) return null;
  if (
    INCLUDED_MISC_CATEGORIES.has(entry.category) ||
    entry.category === 'Miscellaneous'
  ) {
    return 'miscEquipment';
  }
  return null;
}

/** Mounted terms when mounts were not evaluated (unavailable core engine/armor). */
export function createUnavailableProtoMountedTerms(): ProtoMountedWeightTerms {
  return {
    misc: 0,
    miscEquipment: null,
    weapons: null,
    ammo: null,
    powerAmplifiers: 0,
    carryingSpace: 0,
    armoredComponents: 0,
  };
}

/**
 * Accumulate independently measured Java member masses in encounter order.
 * An unknown/ambiguous class (`category === null`) invalidates all mount-fed
 * buckets; a known class with unknown weight invalidates only its own bucket.
 */
export function accumulateProtoMountedTerms(
  mounts: readonly {
    readonly weight: number | null;
    readonly category: ProtoMountWeightCategory | null;
  }[],
): ProtoMountedWeightTerms {
  let weapons: number | null = 0;
  let ammo: number | null = 0;
  let miscEquipment: number | null = 0;

  for (const mount of mounts) {
    if (mount.category === null) {
      return createUnavailableProtoMountedTerms();
    }
    if (mount.category === 'armor') {
      continue;
    }
    if (mount.category === 'weapon') {
      if (mount.weight === null) weapons = null;
      else if (weapons !== null) weapons += mount.weight;
    } else if (mount.category === 'ammo') {
      if (mount.weight === null) ammo = null;
      else if (ammo !== null) ammo += mount.weight;
    } else if (mount.weight === null) {
      miscEquipment = null;
    } else if (miscEquipment !== null) {
      miscEquipment += mount.weight;
    }
  }

  return {
    misc: 0,
    miscEquipment,
    weapons,
    ammo,
    powerAmplifiers: 0,
    carryingSpace: 0,
    armoredComponents: 0,
  };
}
