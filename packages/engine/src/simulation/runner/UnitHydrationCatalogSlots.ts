import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { normalizedWithoutTechPrefix } from '@/utils/equipment/equipmentNameKeys';
/** Critical slot counts the weapon catalog gives, read by slot text or mount. */
import { TRAILING_SLOT_TAG_REGEX } from '@/utils/gameplay/criticalSlotMarkers';

import type { IWeapon } from '../ai/types';

import {
  normalizeCriticalSlotText,
  runtimeWeaponCatalogId,
  stripCriticalSlotRearMarker,
} from './UnitHydrationText';

interface ICatalogWeaponSlotIndex {
  readonly exactId: ReadonlyMap<string, number>;
  readonly exactName: ReadonlyMap<string, number>;
  readonly unprefixed: ReadonlyMap<string, number | 'ambiguous'>;
}

let cachedCatalogWeaponSlotIndex: ICatalogWeaponSlotIndex | undefined;

export function stripSlotTagMarkers(slotText: string): string {
  let cleaned = slotText.trim();
  let previous = '';
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = stripCriticalSlotRearMarker(
      cleaned.replace(TRAILING_SLOT_TAG_REGEX, '').trim(),
    );
  }
  return cleaned;
}

function recordUnprefixedSlotCount(
  map: Map<string, number | 'ambiguous'>,
  key: string,
  slots: number,
): void {
  if (key.length === 0) return;
  const existing = map.get(key);
  if (existing === undefined) map.set(key, slots);
  else if (existing !== slots) map.set(key, 'ambiguous');
}

function catalogWeaponSlotIndex(): ICatalogWeaponSlotIndex {
  if (cachedCatalogWeaponSlotIndex) return cachedCatalogWeaponSlotIndex;

  const exactId = new Map<string, number>();
  const exactName = new Map<string, number>();
  const unprefixed = new Map<string, number | 'ambiguous'>();

  for (const file of WEAPON_CATALOG_FILES) {
    for (const raw of file.items ?? []) {
      const { criticalSlots, id, name, techBase } = raw;
      if (
        typeof id !== 'string' ||
        typeof criticalSlots !== 'number' ||
        !Number.isInteger(criticalSlots) ||
        criticalSlots <= 0
      ) {
        continue;
      }

      if (!exactId.has(id)) exactId.set(id, criticalSlots);
      const normId = normalizeCriticalSlotText(id);
      if (normId.length > 0 && !exactId.has(normId)) {
        exactId.set(normId, criticalSlots);
      }
      if (normId.startsWith('clan')) {
        const clAlias = `cl${normId.slice(4)}`;
        if (!exactId.has(clAlias)) exactId.set(clAlias, criticalSlots);
      }
      if (techBase === 'INNER_SPHERE' && !normId.startsWith('is')) {
        const isAlias = `is${normId}`;
        if (!exactId.has(isAlias)) exactId.set(isAlias, criticalSlots);
      }
      recordUnprefixedSlotCount(
        unprefixed,
        normalizedWithoutTechPrefix(normId),
        criticalSlots,
      );

      if (typeof name === 'string' && name.length > 0) {
        if (!exactName.has(name)) exactName.set(name, criticalSlots);
        const normName = normalizeCriticalSlotText(name);
        if (normName.length > 0 && !exactName.has(normName)) {
          exactName.set(normName, criticalSlots);
        }
        recordUnprefixedSlotCount(
          unprefixed,
          normalizedWithoutTechPrefix(normName),
          criticalSlots,
        );
      }
    }
  }

  cachedCatalogWeaponSlotIndex = { exactId, exactName, unprefixed };
  return cachedCatalogWeaponSlotIndex;
}

export function catalogCriticalSlotsForSlotText(
  slotText: string,
): number | undefined {
  const index = catalogWeaponSlotIndex();
  const stripped = stripSlotTagMarkers(slotText);
  const norm = normalizeCriticalSlotText(stripped);
  return (
    index.exactId.get(norm) ??
    index.exactName.get(stripped) ??
    index.exactName.get(norm)
  );
}

/**
 * Resolve catalog critical-slot count for a hydrated weapon mount without
 * guessing when unknown or tech-ambiguous (e.g. IS vs Clan ER PPC).
 */
export function catalogCriticalSlotsForWeapon(
  weapon: Pick<IWeapon, 'id' | 'name'>,
  slotText?: string,
): number | undefined {
  if (slotText !== undefined) {
    const slotMatch = catalogCriticalSlotsForSlotText(slotText);
    if (slotMatch !== undefined) return slotMatch;
  }

  const index = catalogWeaponSlotIndex();
  const baseId = runtimeWeaponCatalogId(weapon.id);
  const normBaseId = normalizeCriticalSlotText(baseId);
  const normName = normalizeCriticalSlotText(weapon.name);
  const exactMatch =
    index.exactId.get(baseId) ??
    index.exactId.get(normBaseId) ??
    index.exactName.get(weapon.name) ??
    index.exactName.get(normName);
  if (exactMatch !== undefined) return exactMatch;

  const unprefixedId = index.unprefixed.get(
    normalizedWithoutTechPrefix(normBaseId),
  );
  if (typeof unprefixedId === 'number') return unprefixedId;
  const unprefixedName = index.unprefixed.get(
    normalizedWithoutTechPrefix(normName),
  );
  return typeof unprefixedName === 'number' ? unprefixedName : undefined;
}
