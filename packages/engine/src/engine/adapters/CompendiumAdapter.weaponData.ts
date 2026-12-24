import { buildWeaponLookupFromCatalogFiles } from '@/simulation/runner/UnitHydrationCatalogLookup';
import { weaponDataFromCatalog } from '@/simulation/runner/UnitHydrationWeapons';
import {
  ELECTRONICS_CATALOG_FILES,
  preferRegistryEquipment,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';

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

/**
 * The Long Tom artillery piece (LongTom.java). The catalog's older `long-tom`
 * is the Long Tom Cannon (LongTomCannon.java), another gun.
 */
const LONG_TOM_PIECE = /^islongtom(?:-registry)?(?::omni)?$/;
const LONG_TOM_ID = 'islongtom-registry';

export function canonicalizeWeaponId(equipmentId: string): string {
  if (!equipmentId) return equipmentId;
  const raw = equipmentId.toLowerCase().trim();
  const normalized = raw.replace(/[\s/]+/g, '-').replace(/-+/g, '-');

  if (LONG_TOM_PIECE.test(normalized)) return LONG_TOM_ID;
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

/**
 * TAG is catalogued as electronics, with no weapon numbers. The ids and names
 * come from those records; a TAG makes no heat and no damage, and its ranges
 * are MegaMek 48fcb2f64a1b's (ISTAG.java, CLTAG.java, CLLightTAG.java). A C3
 * master is a TAG as well (ISC3M.java:48, ISC3MBS.java:48 extend TAGWeapon).
 * Only the battle's lookup knows them, so construction is unchanged.
 */
const TAG_CATALOG_IDS: Readonly<Record<string, string>> = {
  tag: 'tag',
  istag: 'tag',
  'is-tag': 'tag',
  'clan-tag': 'clan-tag',
  cltag: 'clan-tag',
  'light-tag': 'light-tag',
  'clan-light-tag': 'clan-light-tag',
  cllighttag: 'clan-light-tag',
  'c3-master': 'c3-master',
  'c3-computer-master': 'c3-master',
  isc3masterunit: 'c3-master',
  'c3-boosted-master': 'c3-boosted-master',
  'c3-boosted-system-master': 'c3-boosted-master',
  isc3masterboostedsystemunit: 'c3-boosted-master',
};

function tagWeaponData(equipmentId: string): IWeaponData | undefined {
  const id = TAG_CATALOG_IDS[equipmentId];
  if (id === undefined) return undefined;
  const record = ELECTRONICS_CATALOG_FILES.flatMap(
    (file) => file.items ?? [],
  ).find((item) => item.id === id);
  if (typeof record?.name !== 'string') return undefined;
  const light = id.endsWith('light-tag');
  return {
    id,
    name: record.name,
    shortRange: light ? 3 : 5,
    mediumRange: light ? 6 : 9,
    longRange: light ? 9 : 15,
    extremeRange: light ? 12 : 18,
    damage: 0,
    heat: 0,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

export function getWeaponData(equipmentId: string): IWeaponData | undefined {
  const tag = tagWeaponData(
    equipmentId
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/:omni$/, ''),
  );
  if (tag) return tag;
  const canonicalId = canonicalizeWeaponId(equipmentId);
  if (canonicalId === LONG_TOM_ID) return getOfficialWeaponData(canonicalId);
  const legacy =
    getOfficialWeaponData(canonicalId, fallbackWeaponLookup) ??
    WEAPON_DATABASE[canonicalId];
  const imported = getOfficialWeaponData(equipmentId);
  return withShellDamage(
    preferRegistryEquipment(legacy, imported, equipmentId),
  );
}

/** The catalog lists cruise missiles with damage 0; the shell knows its own. */
function withShellDamage(
  weapon: IWeaponData | undefined,
): IWeaponData | undefined {
  if (!weapon || weapon.damage) return weapon;
  const shell = artilleryWeapon(weapon.id, weapon.name);
  return shell ? { ...weapon, damage: shell.damage } : weapon;
}
