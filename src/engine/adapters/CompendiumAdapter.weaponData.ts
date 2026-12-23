import { buildWeaponLookupFromCatalogFiles } from '@/simulation/runner/UnitHydrationCatalogLookup';
import { weaponDataFromCatalog } from '@/simulation/runner/UnitHydrationWeapons';
import {
  preferRegistryEquipment,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';

import type { IWeaponData } from '../types';

import {
  CLAN_PREFIX_PATTERNS,
  WEAPON_DATABASE,
  WEAPON_ID_ALIASES,
} from './CompendiumWeaponData';

const officialWeaponLookup =
  buildWeaponLookupFromCatalogFiles(WEAPON_CATALOG_FILES);

const fallbackWeaponLookup = buildWeaponLookupFromCatalogFiles(
  WEAPON_CATALOG_FILES,
  false,
);

function getOfficialWeaponData(
  equipmentId: string,
  lookup = officialWeaponLookup,
): IWeaponData | undefined {
  const catalogWeapon = lookup(equipmentId);
  return catalogWeapon ? weaponDataFromCatalog(catalogWeapon) : undefined;
}

export function canonicalizeWeaponId(equipmentId: string): string {
  if (!equipmentId) return equipmentId;
  const raw = equipmentId.toLowerCase().trim();
  const normalized = raw.replace(/[\s/]+/g, '-').replace(/-+/g, '-');

  if (WEAPON_ID_ALIASES[normalized]) {
    return WEAPON_ID_ALIASES[normalized];
  }
  if (fallbackWeaponLookup(normalized) || WEAPON_DATABASE[normalized]) {
    return normalized;
  }
  for (const pattern of CLAN_PREFIX_PATTERNS) {
    if (pattern.test(normalized)) {
      const stripped = normalized.replace(pattern, '');
      const expandedClan = `clan-${stripped}`;
      if (fallbackWeaponLookup(expandedClan)) return expandedClan;
      if (fallbackWeaponLookup(stripped)) return stripped;
      if (WEAPON_DATABASE[stripped]) return stripped;
      if (WEAPON_ID_ALIASES[stripped]) return WEAPON_ID_ALIASES[stripped];
    }
  }
  return normalized;
}

export function getWeaponData(equipmentId: string): IWeaponData | undefined {
  const canonicalId = canonicalizeWeaponId(equipmentId);
  const legacy =
    getOfficialWeaponData(canonicalId, fallbackWeaponLookup) ??
    WEAPON_DATABASE[canonicalId];
  const imported = getOfficialWeaponData(equipmentId);
  return preferRegistryEquipment(legacy, imported, equipmentId);
}
