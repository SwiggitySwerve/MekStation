/**
 * Catalog values corrected on the owner's word of 2026-12-23, against MegaMek
 * 48fcb2f64a1b (paths below megamek/src/megamek/common/).
 */
import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';

import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '../equipmentBVCatalogData';

const catalogRecord = (id: string) =>
  [
    ...WEAPON_CATALOG_FILES,
    ...AMMUNITION_CATALOG_FILES,
    ...ELECTRONICS_CATALOG_FILES,
    ...MISCELLANEOUS_CATALOG_FILES,
  ]
    .flatMap((file) => file.items ?? [])
    .find((item) => item.id === id);

it.each([
  // weapons/handlers/MissileWeaponHandler.java:308-318: 1 per rocket.
  ['rl3', 3, 12],
  ['rl20', 20, 12],
  // equipment/AmmoType.java damagePerShot, ThunderBoltWeaponHandler.java:79-100.
  ['thunderbolt-10', 10, 18],
  ['thunderbolt-15-os', 15, 18],
  ['thunderbolt-20-i-os', 20, 18],
  // Torpedoes reach nothing on dry land; the land ranges stay 0.
  ['lrtorpedo13', 13, 0],
  ['lrtorpedo20-os', 20, 0],
  // weapons/handlers/srm/SRMHandler.java:66-78: 2 per missile.
  ['srt5', 10, 0],
  ['srt6-ios', 12, 0],
  // weapons/battleArmor/innerSphere/laser/ISBALaserVSPSmall.java:74, ISBALaserVSPMedium.java:73.
  ['basmallvsplaser', 5, 6],
  ['isbamediumvsplaser-registry', 9, 9],
  // weapons/handlers/ArtilleryCannonWeaponHandler.java:339: its rack size.
  ['long-tom', 20, 20],
  // weapons/infantry/smg/InfantrySMGBoudicca7.java:68
  ['smg-boudicca-7', 0.6875, 3],
  ['primitive-prototype-lrm-15', 15, 21],
  ['primitive-prototype-srm-6', 12, 9],
])('%s does %d damage and reaches %d hexes', (id, damage, longRange) => {
  expect(getWeaponData(id)).toMatchObject({ damage, longRange });
});

it.each([
  // equipment/MiscType.java:8736, 9106, 9330; createC3SBS 4563 and createIS1CompactHeatSink 6956.
  ['chameleon-light-polarization-shield', { costCBills: 600000 }],
  ['mek-null-signature-system', { costCBills: 1400000 }],
  ['mek-void-signature-system', { costCBills: 2000000 }],
  // weapons/lasers/clan/small/CLERPulseLaserSmall.java:81, weapons/missiles/clan/CLIATM3.java:70
  ['clan-er-small-pulse-laser', { costCBills: 30000 }],
  ['iatm-3', { costCBills: 100000 }],
  // weapons/battleArmor/innerSphere/barl/ISBARL1.java:69 to ISBARL5.java:68
  ['rl1', { costCBills: 1500 }],
  ['rl-5', { costCBills: 6000 }],
  ['c3-boosted-slave', { weight: 3 }],
  ['compact-heat-sink', { weight: 1.5 }],
  // equipment/AmmoType.java:5174, 5209, 6316, 12727.
  ['lb-10-x-cluster-ammo', { costPerTon: 20000 }],
  ['lb-20-x-cluster-ammo', { costPerTon: 34000 }],
  ['ap-gauss-ammo', { costPerTon: 1000 }],
  ['ammo-barracuda-t', { weight: 30 }],
])('%s has the MegaMek price and weight', (id, values) => {
  expect(catalogRecord(id)).toMatchObject(values);
});

// AmmoType.java:6194, 6233, 6325 (MegaMek 48fcb2f64).
it.each(['gauss-ammo', 'ap-gauss-ammo'])('%s does not explode', (id) => {
  expect(catalogRecord(id)).toMatchObject({ isExplosive: false });
});
