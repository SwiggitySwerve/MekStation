/**
 * Shared pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`) mount-class
 * and `TestEntity.java:636-662` misc-exclusion helpers in `catalogWeight.ts`.
 *
 * Pinned Java authority:
 * - `Mounted.java:272-280`, `Entity.java:5105-5139`
 * - `TestEntity.java:627-668,716-725,753-770`
 * - `TAGWeapon.java:55`, `ISC3M.java:52`, `ISC3MBS.java:52`
 * - `ISBPod.java:43`, `ISMPod.java:49`, `ISAPDS.java:51`
 * - `ISAMS.java:52`, `CLAMS.java:53`, `ISLaserAMS.java:53`, `CLLaserAMS.java:53`
 * - `ISVehicularGrenadeLauncher.java:45`
 * - `AmmoType.java:2676,15410-15420` (`createISCoolantPod`)
 * - `ArmorType.java:59`, `MiscType.java:4600,4871,6931-7148,12364`
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import {
  isExcludedTestEntityMiscEquip,
  isNativeMegaMekMiscAmmoId,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';

describe('catalogWeight shared MegaMek Java-class predicates', () => {
  describe('isNativeMegaMekWeaponMount', () => {
    it.each([
      { id: 'medium-laser', category: 'Energy' },
      { id: 'ac-5', category: EquipmentCategory.BALLISTIC_WEAPON },
      { id: 'tag', category: 'TAG' },
      { id: 'clan-tag', category: EquipmentCategory.ELECTRONICS },
      { id: 'light-tag', category: 'TAG' },
      { id: 'clan-light-tag', category: 'TAG' },
      { id: 'c3-master', category: 'C3 System' },
      { id: 'c3-boosted-master', category: EquipmentCategory.ELECTRONICS },
      { id: 'b-pod', category: 'Miscellaneous' },
      { id: 'b-pod', category: EquipmentCategory.MISC_EQUIPMENT },
      { id: 'm-pod', category: 'Miscellaneous' },
      { id: 'risc-apds', category: 'Miscellaneous' },
      { id: 'risc-apds', category: EquipmentCategory.MISC_EQUIPMENT },
      { id: 'ams', category: 'Defensive' },
      { id: 'ams', category: EquipmentCategory.MISC_EQUIPMENT },
      { id: 'clan-ams', category: 'Defensive' },
      { id: 'laser-ams', category: 'Defensive' },
      { id: 'clan-laser-ams', category: 'Defensive' },
      { id: 'vehicular-grenade-launcher', category: 'Miscellaneous' },
    ])('classifies native WeaponType $id ($category) as true', (item) => {
      expect(isNativeMegaMekWeaponMount(item)).toBe(true);
    });

    it.each([
      { id: 'ams', category: EquipmentCategory.AMMUNITION },
      { id: 'ams', category: 'AMS' },
      { id: 'ams', category: 'Ballistic', shotsPerTon: 12 },
      { id: 'ams', category: 'Ballistic', isAmmo: true },
      { id: 'b-pod', category: 'Miscellaneous', isAmmo: true },
      { id: 'plasma-rifle-ammo', category: 'Energy', shotsPerTon: 10 },
      { id: 'is-thumper-ammo', category: 'Artillery', shotsPerTon: 20 },
      { id: 'coolant-pod', category: 'Miscellaneous' },
      { id: 'coolant-pod', category: EquipmentCategory.MISC_EQUIPMENT },
    ])(
      'preserves ammunition precedence over weapon overrides for $id ($category)',
      (item) => {
        expect(isNativeMegaMekWeaponMount(item)).toBe(false);
      },
    );

    it.each([
      { id: 'antipersonnelpod', category: 'Miscellaneous' },
      { id: 'chaffpod', category: 'Miscellaneous' },
      { id: 'c3-slave', category: 'C3 System' },
      { id: 'c3i', category: 'C3 System' },
      { id: 'c3emergencymaster', category: 'C3 System' },
      { id: 'nc3', category: 'Miscellaneous' },
      { id: 'guardian-ecm', category: 'ECM' },
      { id: 'hatchet', category: EquipmentCategory.PHYSICAL_WEAPON },
      { id: 'heavy-armor', category: 'Miscellaneous' },
      { id: 'custom-apds-sensor', category: 'Miscellaneous' },
    ])('keeps non-WeaponType MiscType $id ($category) as false', (item) => {
      expect(isNativeMegaMekWeaponMount(item)).toBe(false);
    });
  });

  describe('isNativeMegaMekMiscAmmoId', () => {
    it('identifies Coolant Pod and rejects non-ammo pods and shared-id weapons', () => {
      expect(isNativeMegaMekMiscAmmoId('coolant-pod')).toBe(true);
      expect(isNativeMegaMekMiscAmmoId('antipersonnelpod')).toBe(false);
      expect(isNativeMegaMekMiscAmmoId('b-pod')).toBe(false);
      expect(isNativeMegaMekMiscAmmoId('m-pod')).toBe(false);
      expect(isNativeMegaMekMiscAmmoId('chaffpod')).toBe(false);
      expect(isNativeMegaMekMiscAmmoId('riscemergencycoolantsystem')).toBe(
        false,
      );
      expect(isNativeMegaMekMiscAmmoId('ams')).toBe(false);
      expect(isNativeMegaMekMiscAmmoId('custom-pod')).toBe(false);
    });
  });

  describe('isExcludedTestEntityMiscEquip', () => {
    it.each([
      // ArmorType catalog records (ArmorType.java:59)
      { id: 'reactive-armor', category: 'Defensive' },
      { id: 'stealth-armor', category: 'Defensive' },
      { id: 'is-reflective-registry', category: 'Miscellaneous' },
      { id: 'clan-reflective-registry', category: 'Miscellaneous' },
      { id: 'is-vehicular-stealth-registry', category: 'Miscellaneous' },
      { id: 'clan-ferro-lamellor-registry', category: 'Miscellaneous' },
      { id: 'clan-electric-discharge-protomech', category: 'Miscellaneous' },
      { id: 'is-ba-stealth-basic-registry', category: 'Miscellaneous' },
      { id: 'clan-ba-reactive-blazer-registry', category: 'Miscellaneous' },
      // Excluded heat sinks (MiscType.java:6931-7124; TestEntity.java:660-662)
      { id: 'single-heat-sink', category: 'Heat Sink' },
      { id: 'double-heat-sink', category: EquipmentCategory.MISC_EQUIPMENT },
      { id: 'clan-double-heat-sink', category: 'Heat Sink' },
      { id: 'compact-heat-sink', category: 'Heat Sink' },
      { id: 'laser-heat-sink', category: 'Heat Sink' },
      { id: '1-compact-heat-sink', category: 'Miscellaneous' },
      { id: '2-compact-heat-sinks', category: 'Miscellaneous' },
      { id: 'double-heat-sink-prototype', category: 'Miscellaneous' },
      { id: 'double-heat-sink-freezers', category: 'Miscellaneous' },
      // Structure/armor placeholders and non-registry TestEntity.java:636-659 IDs
      { id: 'endo-steel', category: EquipmentCategory.STRUCTURAL },
      { id: 'internal-structure-slot-ct', category: 'Miscellaneous' },
      { id: 'armor-slot-lt', category: 'Miscellaneous' },
      { id: 'is-endo-steel', category: 'Miscellaneous' },
      { id: 'clan-endo-composite', category: 'Miscellaneous' },
      { id: 'composite', category: 'Miscellaneous' },
      { id: 'reinforced', category: 'Miscellaneous' },
      { id: 'industrial-structure', category: 'Miscellaneous' },
      { id: 'is-ferro-fibrous', category: 'Miscellaneous' },
      { id: 'heavy-ferro', category: 'Miscellaneous' },
      { id: 'primitive-armor', category: 'Miscellaneous' },
      { id: 'commercial-armor', category: 'Miscellaneous' },
      { id: 'industrial-armor', category: 'Miscellaneous' },
      { id: 'heavy-industrial-armor', category: 'Miscellaneous' },
      { id: 'anti-penetrative-ablative', category: 'Miscellaneous' },
      { id: 'heat-dissipating', category: 'Miscellaneous' },
      { id: 'impact-resistant', category: 'Miscellaneous' },
      { id: 'ballistic-reinforced', category: 'Miscellaneous' },
      { id: 'electric-discharge-armor', category: 'Miscellaneous' },
    ])('excludes TestEntity.java:636-662 item $id ($category)', (item) => {
      expect(isExcludedTestEntityMiscEquip(item)).toBe(true);
    });

    it.each([
      // Genuine MiscType items NOT excluded by TestEntity.java:636-662
      { id: 'heavy-armor', category: 'Miscellaneous' },
      { id: 'heavy-armor', category: EquipmentCategory.MISC_EQUIPMENT },
      { id: 'modulararmor', category: 'Miscellaneous' },
      { id: 'armoredmotivesystem', category: 'Miscellaneous' },
      { id: 'armored-chassis', category: 'Miscellaneous' },
      { id: 'radical-heat-sink-system', category: 'Miscellaneous' },
      {
        id: 'watchdog-composite-electronic-warfare-system-cews',
        category: 'ECM',
      },
      { id: 'veedropchutestealth', category: 'Miscellaneous' },
      { id: 'heat-suit', category: 'Miscellaneous' },
      { id: 'baheatsensor', category: 'Miscellaneous' },
      { id: 'coolant-pod', category: 'Miscellaneous' },
      { id: 'antipersonnelpod', category: 'Miscellaneous' },
      { id: 'guardian-ecm', category: 'ECM' },
      // Non-registry negatives that share substrings with excluded flags
      { id: 'custom-heavy-armor-kit', category: 'Miscellaneous' },
      { id: 'prototype-composite-sensor', category: 'Miscellaneous' },
      { id: 'stealth-drop-chute', category: 'Miscellaneous' },
      { id: 'reactive-chaff-pod', category: 'Miscellaneous' },
    ])('does NOT exclude genuine MiscType $id ($category)', (item) => {
      expect(isExcludedTestEntityMiscEquip(item)).toBe(false);
    });
  });
});
