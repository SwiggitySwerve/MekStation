import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import {
  AMS_WEAPON_IDS,
  ARMOR_SLOTS_EQUIPMENT_ID,
  HEAT_SINK_EQUIPMENT_IDS,
  INTERNAL_STRUCTURE_EQUIPMENT_ID,
} from '@/utils/equipment/equipmentConstants';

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
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (`AmmoType.java:2676,15410-15420`):
 * Catalog items stored under `miscellaneous/` whose pinned Java definition is `AmmoType`.
 */
const NATIVE_MEGAMEK_MISC_AMMO_IDS: ReadonlySet<string> = new Set([
  'coolant-pod',
  'coolant-pod-registry',
]);

export function isNativeMegaMekMiscAmmoId(id: string): boolean {
  return NATIVE_MEGAMEK_MISC_AMMO_IDS.has(id);
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (`TestEntity.java:716-725`):
 * Catalog items stored outside fire-weapon categories whose pinned Java
 * definitions extend `WeaponType` (`Entity.getTotalWeaponList()`):
 * - `electronics/`: `tag`, `clan-tag`, `light-tag`, `clan-light-tag` (`TAGWeapon.java:55`),
 *   `c3-master` (`ISC3M.java:52`), `c3-boosted-master` (`ISC3MBS.java:52`)
 * - `miscellaneous/other.json`: `b-pod` (`ISBPod.java:43` -> `BPodWeapon.java:62`),
 *   `m-pod` (`ISMPod.java:49` -> `MPodWeapon.java:57`), `risc-apds` (`ISAPDS.java:51`),
 *   `vehicular-grenade-launcher` (`ISVehicularGrenadeLauncher.java:45` ->
 *   `VehicularGrenadeLauncherWeapon.java:66`)
 * - `miscellaneous/defensive.json` duplicates: `ams` (`ISAMS.java:52`),
 *   `clan-ams` (`CLAMS.java:53`), `laser-ams` (`ISLaserAMS.java:53`),
 *   `clan-laser-ams` (`CLLaserAMS.java:53`).
 */
const NATIVE_MEGAMEK_NON_FIRE_WEAPON_IDS: ReadonlySet<string> = new Set([
  'tag',
  'clan-tag',
  'light-tag',
  'clan-light-tag',
  'c3-master',
  'c3-boosted-master',
  'b-pod',
  'm-pod',
  ...AMS_WEAPON_IDS,
  'vehicular-grenade-launcher',
]);

/**
 * Whether a catalog or lookup item represents a pinned MegaMek `WeaponType`
 * mount. Ammunition always takes precedence so shared-ID bins (e.g. `ams` in
 * `ammunition/other.json` or `EquipmentCategory.AMMUNITION`) never classify as
 * weapons.
 */
export function isNativeMegaMekWeaponMount(item: {
  readonly id: string;
  readonly category: string;
  readonly shotsPerTon?: number;
  readonly isAmmo?: boolean;
}): boolean {
  if (
    item.isAmmo === true ||
    item.shotsPerTon !== undefined ||
    item.category === EquipmentCategory.AMMUNITION ||
    item.category === 'AMS' ||
    isNativeMegaMekMiscAmmoId(item.id)
  ) {
    return false;
  }
  return (
    isFireWeaponCategory(item.category) ||
    NATIVE_MEGAMEK_NON_FIRE_WEAPON_IDS.has(item.id)
  );
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (`ArmorType.java:59`,
 * `Tank.java:2604-2606`, `TestSupportVehicle.java:1650-1653`):
 * Catalog records of Java `ArmorType` types, charged via armor weight rather
 * than `getWeightMiscEquip()` or vehicle item slots.
 */
const NATIVE_MEGAMEK_ARMOR_TYPE_IDS: ReadonlySet<string> = new Set([
  'reactive-armor',
  'is-reflective-registry',
  'clan-reflective-registry',
  'stealth-armor',
  'is-vehicular-stealth-registry',
  'clan-ferro-lamellor-registry',
  'clan-electric-discharge-protomech',
  'is-ba-advanced-registry',
  'is-ba-stealth-basic-registry',
  'clan-ba-stealth-basic-registry',
  'is-ba-stealth-standard-registry',
  'clan-ba-stealth-standard-registry',
  'is-ba-stealth-improved-registry',
  'clan-ba-stealth-improved-registry',
  'is-ba-stealth-prototype-registry',
  'clan-ba-fire-resistant-registry',
  'is-ba-mimetic-registry',
  'is-ba-laser-reflective-reflec-glazed-registry',
  'clan-ba-laser-reflective-reflec-glazed-registry',
  'is-ba-reactive-blazer-registry',
  'clan-ba-reactive-blazer-registry',
]);

export function isNativeMegaMekArmorTypeId(id: string): boolean {
  return NATIVE_MEGAMEK_ARMOR_TYPE_IDS.has(id);
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (`MiscType.java:6931,6964,6991,7018,7042,7066,7095,7124`):
 * `MiscType` heat sinks carrying `F_HEAT_SINK`, `F_DOUBLE_HEAT_SINK`, or
 * `F_IS_DOUBLE_HEAT_SINK_PROTOTYPE`, excluded from `TestEntity.getWeightMiscEquip()`
 * (`TestEntity.java:660-662`). `radical-heat-sink-system` (`F_RADICAL_HEATSINK`,
 * `MiscType.java:7148`) is not excluded.
 */
const EXCLUDED_TEST_ENTITY_HEAT_SINK_IDS: ReadonlySet<string> = new Set([
  ...HEAT_SINK_EQUIPMENT_IDS,
  '1-compact-heat-sink',
  '2-compact-heat-sinks',
  'double-heat-sink-prototype',
  'double-heat-sink-freezers',
]);

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (`TestEntity.java:636-659`):
 * Structure and armor `MiscType` placeholder IDs (both registry and non-registry).
 * Explicitly does not match `heavy-armor` (`MiscType.createHeavyArmor()`,
 * `MiscType.java:12364`, `F_TOOLS | S_HEAVY_ARMOR`, not excluded) or unrelated
 * misc items sharing substrings (`modulararmor`, `veedropchutestealth`, etc.).
 */
const EXCLUDED_TEST_ENTITY_STRUCTURE_ARMOR_PATTERN =
  /^(?:(?:is|clan)-?)?(?:endo-?(?:steel(?:-proto(?:type)?)?|composite)|composite(?:-structure)?|reinforced(?:-structure)?|industrial-structure|ferro-?(?:fibrous(?:-proto(?:type)?)?|lamellor|alum(?:inum)?)|light-ferro(?:-fibrous)?|heavy-ferro(?:-fibrous)?|reactive(?:-armor)?|reflective(?:-armor)?|hardened(?:-armor)?|primitive-armor|commercial-armor|industrial-armor|heavy-industrial-armor|anti-penetrative(?:-ablative)?(?:-armor)?|heat-dissipating(?:-armor)?|impact-resistant(?:-armor)?|ballistic-reinforced(?:-armor)?|electric-discharge(?:-armor|-protomech)?|stealth(?:-armor)?)(?:-registry)?$/i;

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (`TestEntity.java:636-662`):
 * `MiscType` structure, armor, and heat-sink placeholders excluded from
 * `TestEntity.getWeightMiscEquip()`.
 */
export function isExcludedTestEntityMiscEquip(item: {
  readonly id: string;
  readonly category: string;
}): boolean {
  return (
    isNativeMegaMekArmorTypeId(item.id) ||
    EXCLUDED_TEST_ENTITY_HEAT_SINK_IDS.has(item.id) ||
    item.category === EquipmentCategory.STRUCTURAL ||
    item.category === 'Heat Sink' ||
    item.id.startsWith(INTERNAL_STRUCTURE_EQUIPMENT_ID) ||
    item.id.startsWith(ARMOR_SLOTS_EQUIPMENT_ID) ||
    EXCLUDED_TEST_ENTITY_STRUCTURE_ARMOR_PATTERN.test(item.id)
  );
}
