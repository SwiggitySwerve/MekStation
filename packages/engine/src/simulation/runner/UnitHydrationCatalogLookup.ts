import { normalizeEquipmentId as normalizeCatalogEquipmentId } from '@/utils/construction/equipmentBV/normalization';
import { nativeIdentityId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import {
  isLegacyEquipmentId,
  preferRegistryEquipment,
  NAME_MAPPINGS_DATA,
} from '@/utils/construction/equipmentBVCatalogData';
import {
  normalizeEquipmentSignalKey,
  normalizedWithoutTechPrefix,
} from '@/utils/equipment/equipmentNameKeys';
import { ROUNDS_WITHOUT_RULE } from '@/utils/equipment/roundsWithoutRule';

import type {
  AmmoLookup,
  ICatalogAmmoStats,
  ICatalogWeaponStats,
  WeaponLookup,
} from './UnitHydrationTypes';

import { normalizeCriticalSlotText } from './UnitHydrationText';

const SOURCE_BACKED_WEAPON_LOOKUP_ALIASES = {
  'plasma-cannon': 'clan-plasma-cannon',
  plasmacannon: 'clan-plasma-cannon',
  clplasmacannon: 'clan-plasma-cannon',
  clanplasmacannon: 'clan-plasma-cannon',
  plasmarifle: 'plasma-rifle',
  isplasmarifle: 'plasma-rifle',
} satisfies Readonly<Record<string, string>>;

type CatalogWeaponCandidate = ICatalogWeaponStats & {
  readonly techBase?: unknown;
};

function readCatalogWeaponCandidate(
  raw: unknown,
): CatalogWeaponCandidate | null {
  if (!raw || typeof raw !== 'object') return null;

  const item = raw as Record<string, unknown>;
  const id = item.id;
  const damage = item.damage;
  const heat = item.heat;
  const name = item.name;
  const ranges = item.ranges;

  if (
    typeof id !== 'string' ||
    (typeof damage !== 'number' && typeof damage !== 'string') ||
    typeof heat !== 'number' ||
    typeof name !== 'string' ||
    !ranges ||
    typeof ranges !== 'object'
  ) {
    return null;
  }

  const rangeRecord = ranges as Record<string, unknown>;
  const subType = item.subType;

  return {
    id,
    name,
    ...(typeof subType === 'string' ? { subType } : {}),
    damage,
    heat,
    ranges: {
      minimum:
        typeof rangeRecord.minimum === 'number' ? rangeRecord.minimum : 0,
      short: typeof rangeRecord.short === 'number' ? rangeRecord.short : 0,
      medium: typeof rangeRecord.medium === 'number' ? rangeRecord.medium : 0,
      long: typeof rangeRecord.long === 'number' ? rangeRecord.long : 0,
    },
    ammoPerTon: typeof item.ammoPerTon === 'number' ? item.ammoPerTon : -1,
    special: Array.isArray(item.special)
      ? item.special.filter(
          (entry): entry is string => typeof entry === 'string',
        )
      : [],
    techBase: item.techBase,
  };
}

function addWeaponAlias(
  map: Map<string, ICatalogWeaponStats>,
  alias: string,
  weapon: ICatalogWeaponStats,
): void {
  if (alias.length === 0) return;
  if (!map.has(alias)) {
    map.set(alias, weapon);
  }

  const normalizedAlias = normalizeCriticalSlotText(alias);
  if (!map.has(normalizedAlias)) {
    map.set(normalizedAlias, weapon);
  }
}

function addTechBaseWeaponAliases(
  map: Map<string, ICatalogWeaponStats>,
  candidate: CatalogWeaponCandidate,
  weapon: ICatalogWeaponStats,
): void {
  const compactId = normalizeCriticalSlotText(candidate.id);
  const unprefixedCompactId = normalizedWithoutTechPrefix(compactId);

  if (candidate.techBase === 'CLAN') {
    addWeaponAlias(map, `cl${unprefixedCompactId}`, weapon);
    addWeaponAlias(map, `clan${unprefixedCompactId}`, weapon);
  } else {
    // An item of both technologies keeps its Inner Sphere spelling.
    addWeaponAlias(map, `is${compactId}`, weapon);
  }
}

function addSourceBackedWeaponAliases(
  map: Map<string, ICatalogWeaponStats>,
): void {
  for (const [alias, canonicalId] of Object.entries(
    SOURCE_BACKED_WEAPON_LOOKUP_ALIASES,
  )) {
    const stats = map.get(canonicalId);
    if (stats) {
      addWeaponAlias(map, alias, stats);
    }
  }
}

export function buildWeaponLookupFromCatalogFiles(
  files: readonly { items?: readonly unknown[] }[],
  allowRegistry = true,
): WeaponLookup {
  const map = new Map<string, ICatalogWeaponStats>();
  const generated = new Map<string, ICatalogWeaponStats>();

  for (const file of files) {
    for (const raw of file.items ?? []) {
      const candidate = readCatalogWeaponCandidate(raw);
      if (candidate === null) continue;

      const { techBase: _techBase, ...weapon } = candidate;
      if (!isLegacyEquipmentId(weapon.id)) {
        generated.set(weapon.id, weapon);
        continue;
      }
      map.set(weapon.id, weapon);
      addWeaponAlias(map, weapon.id, weapon);
      addWeaponAlias(map, weapon.name, weapon);
      addTechBaseWeaponAliases(map, candidate, weapon);
    }
  }

  addSourceBackedWeaponAliases(map);

  return (id: string) => {
    const identity = nativeIdentityId(id);
    if (identity) {
      // The identity can be an imported record, which has no aliases in `map`.
      const imported = allowRegistry ? generated.get(identity) : undefined;
      return map.get(identity) ?? imported ?? null;
    }
    const canonical = normalizeCatalogEquipmentId(id);
    const previous = normalizeCatalogEquipmentId(id, undefined, false);
    const normalized = normalizeEquipmentSignalKey(id);
    const legacy =
      map.get(id) ??
      map.get(previous) ??
      map.get(normalizeCriticalSlotText(id)) ??
      map.get(normalized) ??
      map.get(normalizedWithoutTechPrefix(normalized)) ??
      null;
    const imported = allowRegistry ? generated.get(canonical) : undefined;
    return preferRegistryEquipment(legacy, imported, id);
  };
}

function addAmmoAlias(
  byAlias: Map<string, ICatalogAmmoStats>,
  alias: string,
  ammo: ICatalogAmmoStats,
): void {
  if (alias.length === 0) return;
  byAlias.set(alias, ammo);
  byAlias.set(normalizeCriticalSlotText(alias), ammo);
}

function readCatalogAmmoStats(raw: unknown): ICatalogAmmoStats | null {
  if (!raw || typeof raw !== 'object') return null;

  const item = raw as Record<string, unknown>;
  const id = item.id;
  const name = item.name;
  const shotsPerTon = item.shotsPerTon;
  const isExplosive = item.isExplosive;

  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof shotsPerTon !== 'number' ||
    typeof isExplosive !== 'boolean'
  ) {
    return null;
  }

  return {
    id,
    name,
    shotsPerTon,
    isExplosive,
    compatibleWeaponIds: Array.isArray(item.compatibleWeaponIds)
      ? item.compatibleWeaponIds.filter(
          (weaponId): weaponId is string => typeof weaponId === 'string',
        )
      : [],
  };
}

export function buildAmmoLookupFromCatalogFiles(
  files: readonly { items?: readonly unknown[] }[],
): AmmoLookup {
  const byId = new Map<string, ICatalogAmmoStats>();
  const byAlias = new Map<string, ICatalogAmmoStats>();

  for (const file of files) {
    for (const raw of file.items ?? []) {
      const ammo = readCatalogAmmoStats(raw);
      if (ammo === null || ROUNDS_WITHOUT_RULE.has(ammo.id)) continue;

      byId.set(ammo.id, ammo);
      if (!isLegacyEquipmentId(ammo.id)) continue;
      addAmmoAlias(byAlias, ammo.id, ammo);
      addAmmoAlias(byAlias, ammo.name, ammo);
    }
  }

  for (const [alias, mappedId] of Object.entries(NAME_MAPPINGS_DATA)) {
    if (typeof mappedId !== 'string' || !isLegacyEquipmentId(mappedId))
      continue;
    const ammo = byId.get(mappedId);
    if (ammo) {
      addAmmoAlias(byAlias, alias, ammo);
      addAmmoAlias(byAlias, mappedId, ammo);
    }
  }

  return (idOrName: string) => {
    const canonical = normalizeCatalogEquipmentId(idOrName);
    const previous = normalizeCatalogEquipmentId(idOrName, undefined, false);
    const legacy =
      byAlias.get(nativeIdentityId(idOrName) ?? idOrName) ??
      byAlias.get(previous) ??
      byAlias.get(normalizeCriticalSlotText(idOrName)) ??
      null;
    const imported = byId.get(canonical);
    return preferRegistryEquipment(legacy, imported, idOrName);
  };
}
