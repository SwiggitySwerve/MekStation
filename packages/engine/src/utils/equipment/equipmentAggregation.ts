import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
import type { IWeapon } from '@/types/equipment/weapons';

/**
 * Equipment Aggregation Utilities
 *
 * Functions that aggregate equipment from multiple type-definition arrays
 * into unified IEquipmentItem collections for browsing and lookup.
 *
 */
import { convertWeapon } from '@/services/equipment/EquipmentConverters';
import { type IAmmunition } from '@/types/equipment/AmmunitionTypes';
import {
  ARTILLERY_WEAPONS,
  CAPITAL_WEAPONS,
} from '@/types/equipment/ArtilleryTypes';
import {
  ALL_ELECTRONICS,
  type IElectronics,
} from '@/types/equipment/ElectronicsTypes';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import {
  ALL_MISC_EQUIPMENT,
  type IMiscEquipment,
} from '@/types/equipment/MiscEquipmentTypes';
import {
  PHYSICAL_WEAPON_DEFINITIONS,
  type IPhysicalWeapon,
} from '@/types/equipment/PhysicalWeaponTypes';

import ballisticOther from '../../../../../public/data/equipment/official/weapons/ballistic-other.json';
import registryWeapons from '../../../../../public/data/equipment/official/weapons/java-registry.json';
import { weaponCategoryToEquipmentCategory } from './categoryRegistry';
import { AMS_WEAPON_IDS } from './equipmentConstants';

// The legacy artillery table uses the cannon's catalog ID for the field piece.
// Keep both official identities available before asynchronous loading finishes.
// MegaMek 48fcb2f64, LongTomCannon.java:60–73 and LongTom.java:57–74.
const longTomDefinitions = [
  ...ballisticOther.items.filter((item) => item.id === 'long-tom'),
  ...registryWeapons.items.filter((item) => item.id === 'islongtom-registry'),
];

// The ids `arrow-iv` and `clan-arrow-iv` stand for the catalog's launchers.
const arrowIvDefinitions = [
  { id: 'arrow-iv', name: 'Arrow IV', record: 'arrow-iv-launcher' },
  {
    id: 'clan-arrow-iv',
    name: 'Arrow IV (Clan)',
    record: 'clan-arrow-iv-launcher',
  },
].flatMap(({ id, name, record }) =>
  ballisticOther.items
    .filter((item) => item.id === record)
    .map((item) => ({ ...item, id, name })),
);

export function getAllWeapons(): readonly IWeapon[] {
  const artillery = ARTILLERY_WEAPONS.flatMap((item) =>
    item.id === 'long-tom' ? longTomDefinitions.map(convertWeapon) : [item],
  );
  return [
    ...artillery,
    ...arrowIvDefinitions.map(convertWeapon),
    ...CAPITAL_WEAPONS,
  ];
}

export function getAllAmmunition(): readonly IAmmunition[] {
  return [];
}

export function getAllElectronics(): readonly IElectronics[] {
  return ALL_ELECTRONICS;
}

export function getAllMiscEquipment(): readonly IMiscEquipment[] {
  return ALL_MISC_EQUIPMENT;
}

function getAllPhysicalWeapons(): readonly IPhysicalWeapon[] {
  return PHYSICAL_WEAPON_DEFINITIONS;
}

/**
 * Get equipment as unified items (for browsing UI)
 */
export function getAllEquipmentItems(): IEquipmentItem[] {
  const items: IEquipmentItem[] = [];

  // Weapons - use centralized category registry
  for (const weapon of getAllWeapons()) {
    const category = weaponCategoryToEquipmentCategory(weapon.category);

    // AMS weapons should also appear in "Other" (defensive systems)
    const additionalCategories = AMS_WEAPON_IDS.includes(weapon.id)
      ? [EquipmentCategory.MISC_EQUIPMENT]
      : undefined;

    items.push({
      id: weapon.id,
      name: weapon.name,
      ammoPerTon: weapon.ammoPerTon,
      flags: weapon.flags,
      special: weapon.special,
      category,
      additionalCategories,
      techBase: weapon.techBase,
      rulesLevel: weapon.rulesLevel,
      weight: weapon.weight,
      heat: weapon.heat,
      damage: weapon.damage,
      ranges: weapon.ranges,
      criticalSlots: weapon.criticalSlots,
      costCBills: weapon.costCBills,
      battleValue: weapon.battleValue,
      introductionYear: weapon.introductionYear,
      extinctionYear: weapon.extinctionYear,
      reintroductionYear: weapon.reintroductionYear,
    });
  }

  // Ammunition
  for (const ammo of getAllAmmunition()) {
    items.push({
      id: ammo.id,
      name: ammo.name,
      category: EquipmentCategory.AMMUNITION,
      techBase: ammo.techBase,
      rulesLevel: ammo.rulesLevel,
      weight: ammo.weight,
      criticalSlots: ammo.criticalSlots,
      costCBills: ammo.costPerTon,
      compatibleWeaponIds: ammo.compatibleWeaponIds,
      battleValue: ammo.battleValue,
      introductionYear: ammo.introductionYear,
      extinctionYear: ammo.extinctionYear,
      reintroductionYear: ammo.reintroductionYear,
    });
  }

  // Electronics and misc equipment have no synchronous fallback: they come
  // from the JSON catalogs through the async loader.

  // Physical Weapons (melee weapons like Hatchet, Sword, Lance, etc.)
  // Weight and slots are variable based on mech tonnage - set to 0 to indicate variable
  for (const physicalWeapon of getAllPhysicalWeapons()) {
    // Generate ID from weapon type (lowercase, hyphenated)
    const id = physicalWeapon.type.toLowerCase().replace(/\s+/g, '-');

    items.push({
      id,
      name: physicalWeapon.name,
      category: EquipmentCategory.PHYSICAL_WEAPON,
      techBase: physicalWeapon.techBase,
      rulesLevel: physicalWeapon.rulesLevel,
      weight: 0, // Variable: depends on mech tonnage
      criticalSlots: 0, // Variable: depends on mech tonnage
      costCBills: 0, // Variable: calculated based on weight
      battleValue: 0, // Variable: calculated based on damage
      introductionYear: physicalWeapon.introductionYear,
      extinctionYear: physicalWeapon.extinctionYear,
      reintroductionYear: physicalWeapon.reintroductionYear,
      variableEquipmentId: id, // Physical weapons use their ID as the formula ID
    });
  }

  return items;
}

export function getEquipmentById(id: string): IEquipmentItem | undefined {
  return getAllEquipmentItems().find((e) => e.id === id);
}
