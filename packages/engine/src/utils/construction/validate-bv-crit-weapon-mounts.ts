import type { UnitData } from './validate-bv-types';

import {
  isRegistryEquipment,
  techRouteId,
  WEAPON_CATALOG_FILES,
} from './equipmentBVCatalogData';
import { getEquipmentEntry } from './equipmentBVResolver';
import { normalizeCritName } from './validate-bv-normalizers';

export interface CritWeaponMountCounts {
  rearWeaponCountByLoc: Map<string, Map<string, number>>;
  turretWeaponCountByLoc: Map<string, Map<string, number>>;
}

let _weaponSlotCache: Map<string, number> | null = null;
const displayIds = new Map<string, string | null>();

function getWeaponSlotCounts(): Map<string, number> {
  if (_weaponSlotCache) return _weaponSlotCache;
  _weaponSlotCache = new Map();
  for (const file of WEAPON_CATALOG_FILES) {
    for (const item of file.items ?? []) {
      if (
        typeof item.id !== 'string' ||
        typeof item.criticalSlots !== 'number' ||
        item.criticalSlots <= 0
      )
        continue;
      const norm = item.id.toLowerCase().replace(/[^a-z0-9]/g, '');
      _weaponSlotCache.set(norm, item.criticalSlots);
      if (typeof item.name === 'string') {
        const name = item.name.trim().toLowerCase();
        const existing = displayIds.get(name);
        displayIds.set(
          name,
          existing === undefined || existing === item.id ? item.id : null,
        );
      }
      const clanNorm = ('clan' + item.id)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      if (!_weaponSlotCache.has(clanNorm))
        _weaponSlotCache.set(clanNorm, item.criticalSlots);
    }
  }
  return _weaponSlotCache;
}

/** The save writer uses display names. Accept only unambiguous weapon names,
 * preserving native identifiers and the existing alias precedence. */
export function criticalWeaponId(name: string): string {
  if (getEquipmentEntry(name)) return name;
  getWeaponSlotCounts();
  return displayIds.get(name.toLowerCase().trim()) ?? name;
}

interface IMarkerContext {
  readonly techBase: string;
  /** The mixed-tech list can name both mounts with the same generic id. */
  readonly clanDetected?: boolean;
}

/** Whether the Clans have their own record of a weapon both sides may use: the
 * SRM 6 has one (`clan-srm-6`), a prototype rocket launcher has none. */
function hasClanRecord(id: string): boolean {
  return getEquipmentEntry(`clan-${id}`)?.id === `clan-${id}`;
}

/** Split mounts match by family. Facing markers also need the resolved side
 * on mixed designs (MtfFile.java:1014-1021,1052,1132-1134 at 48fcb2f64). */
export function criticalWeaponIdentity(
  name: string,
  marker?: IMarkerContext,
): {
  key: string;
  slots: number;
} {
  const clean = name
    .replace(/^\d+-/, '')
    .replace(/\s*\((?:R|T|OMNIPOD)\)/gi, '')
    .trim();
  // MtfFile.java:1052,1210-1212 (48fcb2f64). A mixed chassis reads
  // the token itself. For example, SRT 6 takes the two-slot IS record,
  // while CLSRT6 takes the one-slot Clan record (ISSRT6.java:55-67,
  // CLSRT6.java:62-74). ISImprovedNarc and inarc share a single route.
  const routed =
    marker &&
    techRouteId(
      clean,
      marker.techBase === 'CLAN' || marker.clanDetected === true,
    );
  const id = routed ?? criticalWeaponId(clean);
  const entry = getEquipmentEntry(id);
  let identity = normalizeCritName(
    (entry?.id ?? clean).replace(/-registry$/, '').replace(/^clan-/, ''),
  );
  // Legacy lookup can resolve a prototype slug to its ordinary family. Retain
  // the source kind when comparing it with a native suffix-style identity.
  if (
    normalizeCritName(clean).includes('prototype') &&
    !identity.includes('prototype')
  ) {
    identity += 'prototype';
  }
  const family = identity.replace(/^prototype(.+)$/, '$1prototype');
  // A location hint disambiguates generic list entries only. A native
  // registry id already specifies the record. CL-prefixed prototypes can
  // be shared (PrototypeRL10.java:56,73 and PrototypeRL15.java:56,74).
  const clanMarker =
    marker?.techBase === 'MIXED' &&
    (entry?.techBase === 'CLAN' ||
      (marker.clanDetected &&
        !(entry?.techBase === 'BOTH' && !hasClanRecord(entry.id)) &&
        !isRegistryEquipment(id)));
  return {
    key: clanMarker ? `clan:${family}` : family,
    slots:
      entry?.criticalSlots ||
      getWeaponSlotCounts().get(normalizeCritName(clean)) ||
      1,
  };
}

/** Consume one marker for the same resolved weapon family, retaining tech-specific
 * slot counts when assembling mounts. MtfFile.java:1015-1023,1062 (48fcb2f64).
 */
export function consumeCritWeaponMount(
  counts: Map<string, number> | undefined,
  equipmentId: string,
  marker: IMarkerContext,
): boolean {
  if (!counts?.size) return false;
  const key = criticalWeaponIdentity(equipmentId, marker).key;
  const count = counts.get(key) ?? 0;
  if (count <= 0) return false;
  counts.set(key, count - 1);
  return true;
}

function countMarkedWeaponsByLocation(
  unit: UnitData,
  marker: 'R' | 'T',
): Map<string, Map<string, number>> {
  const countsByLoc = new Map<string, Map<string, number>>();

  for (const [loc, slots] of Object.entries(unit.criticalSlots || {})) {
    if (!Array.isArray(slots)) continue;
    const locKey = loc.toUpperCase();
    let previousWeaponNorm: string | null = null;
    let previousSlotsPerWeapon = 1;
    let runLength = 0;

    const flushRun = () => {
      if (previousWeaponNorm && runLength > 0) {
        const weaponCount = Math.max(
          1,
          Math.round(runLength / previousSlotsPerWeapon),
        );
        if (!countsByLoc.has(locKey)) countsByLoc.set(locKey, new Map());
        const locMap = countsByLoc.get(locKey)!;
        locMap.set(
          previousWeaponNorm,
          (locMap.get(previousWeaponNorm) ?? 0) + weaponCount,
        );
      }
    };

    for (const slot of slots) {
      if (!slot || typeof slot !== 'string') {
        flushRun();
        previousWeaponNorm = null;
        runLength = 0;
        continue;
      }
      const slotClean = slot.replace(/\s*\(omnipod\)/gi, '').trim();
      const slotLo = slotClean.toLowerCase();
      if (
        !new RegExp(`\\(${marker}\\)`, 'i').test(slotClean) ||
        slotLo.includes('ammo') ||
        slotLo.includes('heat sink') ||
        slotLo.includes('engine') ||
        slotLo.includes('gyro') ||
        slotLo.includes('case') ||
        (marker === 'R' && slotLo.includes('lift hoist'))
      ) {
        flushRun();
        previousWeaponNorm = null;
        runLength = 0;
        continue;
      }
      const { key: weaponNorm, slots: slotsPerWeapon } = criticalWeaponIdentity(
        slotClean,
        unit,
      );
      if (weaponNorm === previousWeaponNorm) {
        runLength++;
      } else {
        flushRun();
        previousWeaponNorm = weaponNorm;
        previousSlotsPerWeapon = slotsPerWeapon;
        runLength = 1;
      }
    }
    flushRun();
  }

  return countsByLoc;
}

export function countCritWeaponMounts(unit: UnitData): CritWeaponMountCounts {
  return {
    rearWeaponCountByLoc: countMarkedWeaponsByLocation(unit, 'R'),
    turretWeaponCountByLoc: countMarkedWeaponsByLocation(unit, 'T'),
  };
}
