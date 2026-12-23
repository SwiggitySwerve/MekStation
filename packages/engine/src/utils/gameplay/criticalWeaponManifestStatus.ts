/**
 * Manifest-backed weapon critical-slot status and location helpers (CJ-2).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TWGameManager.java:20885-20906`: a critical hit disables only `cs.getMount()`,
 *   never healthy sibling mounts sharing a display name.
 * - `Mounted.java:763-771`: mount readiness checks `!destroyed && !missing && !jammed`.
 */

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

export interface IWeaponIdentityCandidate {
  readonly id?: string;
  readonly weaponId?: string;
  readonly name?: string;
  readonly weaponName?: string;
  readonly location?: string | null;
  readonly vehicleMountLocation?: string | null;
}

export interface IManifestWeaponCriticalStatus {
  readonly matchedSlotCount: number;
  readonly destroyedSlotCount: number;
  readonly destroyed: boolean;
  readonly locations: readonly string[];
}

export type CanonicalLocationFn = (
  location: string | null | undefined,
) => string | undefined;

export function candidateWeaponId(weapon: IWeaponIdentityCandidate): string {
  return weapon.weaponId ?? weapon.id ?? '';
}

export function candidateWeaponName(
  weapon: IWeaponIdentityCandidate,
): string | undefined {
  const name = weapon.weaponName ?? weapon.name;
  return typeof name === 'string' && name.length > 0 ? name : undefined;
}

export function hasExactDestroyedEntry(
  entries: readonly string[] | undefined,
  id: string,
): boolean {
  return Boolean(entries && id.length > 0 && entries.includes(id));
}

/**
 * Inspect exact per-`weaponId` critical-slot status and mounted locations from
 * a unit's live `criticalSlotManifest`. Never matches by display name.
 */
export function getManifestWeaponCriticalStatus(
  weaponId: string,
  manifest: CriticalSlotManifest | undefined,
  canonicalizeLocation?: CanonicalLocationFn,
): IManifestWeaponCriticalStatus {
  if (!manifest || weaponId.length === 0) {
    return {
      matchedSlotCount: 0,
      destroyedSlotCount: 0,
      destroyed: false,
      locations: [],
    };
  }

  let matchedSlotCount = 0;
  let destroyedSlotCount = 0;
  const locations = new Set<string>();

  for (const [location, slots] of Object.entries(manifest)) {
    for (const slot of slots) {
      if (slot.weaponId !== weaponId) continue;
      matchedSlotCount++;
      if (slot.destroyed === true || slot.missing === true) {
        destroyedSlotCount++;
      }
      const canonical = canonicalizeLocation
        ? canonicalizeLocation(location)
        : location;
      if (canonical) locations.add(canonical);
    }
  }

  return {
    matchedSlotCount,
    destroyedSlotCount,
    destroyed: destroyedSlotCount > 0,
    locations: Array.from(locations),
  };
}

export function deriveWeaponRosterFromManifest(
  manifest: CriticalSlotManifest | undefined,
): readonly IWeaponIdentityCandidate[] {
  if (!manifest) return [];
  const seen = new Set<string>();
  const roster: IWeaponIdentityCandidate[] = [];
  for (const [location, slots] of Object.entries(manifest)) {
    for (const slot of slots) {
      if (
        typeof slot.weaponId !== 'string' ||
        slot.weaponId.length === 0 ||
        seen.has(slot.weaponId)
      ) {
        continue;
      }
      seen.add(slot.weaponId);
      roster.push({ id: slot.weaponId, name: slot.componentName, location });
    }
  }
  return roster;
}

/**
 * Resolve a safe sibling roster for `getLiveWeaponLegality`:
 * - Empty or absent inventories fall back to the manifest when available.
 * - Incomplete explicit rosters (missing manifest siblings sharing a display
 *   name) merge onto `deriveWeaponRosterFromManifest(manifest)` in manifest
 *   order while keeping richer explicit metadata, so selected-only slices never
 *   override manifest rosters.
 */
export function resolveLiveWeaponLegalityRoster(
  explicitRoster: readonly IWeaponIdentityCandidate[] | undefined,
  manifest: CriticalSlotManifest | undefined,
): readonly IWeaponIdentityCandidate[] | undefined {
  const manifestRoster = deriveWeaponRosterFromManifest(manifest);
  if (!explicitRoster?.length) {
    return manifestRoster.length > 0 ? manifestRoster : undefined;
  }
  if (manifestRoster.length === 0) {
    return explicitRoster;
  }

  const explicitById = new Map<string, IWeaponIdentityCandidate>();
  const explicitNames = new Set<string>();
  for (const entry of explicitRoster) {
    const id = candidateWeaponId(entry);
    if (id.length > 0 && !explicitById.has(id)) {
      explicitById.set(id, entry);
    }
    const name = candidateWeaponName(entry);
    if (name !== undefined) {
      explicitNames.add(name);
    }
  }

  const missingManifestSibling = manifestRoster.some((entry) => {
    const id = candidateWeaponId(entry);
    const name = candidateWeaponName(entry);
    return (
      id.length > 0 &&
      !explicitById.has(id) &&
      (name === undefined || explicitNames.has(name))
    );
  });
  if (!missingManifestSibling) {
    return explicitRoster;
  }

  const merged: IWeaponIdentityCandidate[] = [];
  const seenIds = new Set<string>();
  for (const manifestEntry of manifestRoster) {
    const id = candidateWeaponId(manifestEntry);
    if (id.length > 0) seenIds.add(id);
    merged.push(
      id.length > 0 ? (explicitById.get(id) ?? manifestEntry) : manifestEntry,
    );
  }
  for (const entry of explicitRoster) {
    const id = candidateWeaponId(entry);
    if (id.length === 0 || !seenIds.has(id)) {
      merged.push(entry);
    }
  }
  return merged;
}

export function buildEffectiveRosterForWeapon(
  weapon: IWeaponIdentityCandidate,
  manifest: CriticalSlotManifest | undefined,
  explicitRoster?: readonly IWeaponIdentityCandidate[],
): {
  readonly roster: readonly IWeaponIdentityCandidate[];
  readonly rosterKnownComplete: boolean;
} {
  const baseRoster = resolveLiveWeaponLegalityRoster(explicitRoster, manifest);
  if (baseRoster) {
    const id = candidateWeaponId(weapon);
    const present =
      id.length > 0 &&
      baseRoster.some((entry) => candidateWeaponId(entry) === id);
    return {
      roster: present ? baseRoster : [...baseRoster, weapon],
      rosterKnownComplete: true,
    };
  }
  return { roster: [weapon], rosterKnownComplete: false };
}

export function collectDestroyedManifestWeaponNames(
  manifest: CriticalSlotManifest | undefined,
): ReadonlyMap<string, string> {
  const destroyedById = new Map<string, string>();
  if (!manifest) return destroyedById;
  for (const slots of Object.values(manifest)) {
    for (const slot of slots) {
      if (
        typeof slot.weaponId === 'string' &&
        slot.weaponId.length > 0 &&
        (slot.destroyed === true || slot.missing === true) &&
        !destroyedById.has(slot.weaponId)
      ) {
        destroyedById.set(slot.weaponId, slot.componentName);
      }
    }
  }
  return destroyedById;
}

export function collectDestroyedNameOnlyManifestLocations(
  manifest: CriticalSlotManifest | undefined,
  canonicalizeLocation: CanonicalLocationFn,
): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const countsByName = new Map<string, Map<string, number>>();
  if (!manifest) return countsByName;
  for (const [location, slots] of Object.entries(manifest)) {
    const canonicalLoc = canonicalizeLocation(location);
    if (!canonicalLoc) continue;
    for (const slot of slots) {
      if (
        slot.componentType !== 'weapon' ||
        (slot.destroyed !== true && slot.missing !== true) ||
        (typeof slot.weaponId === 'string' && slot.weaponId.length > 0)
      ) {
        continue;
      }
      const byLoc =
        countsByName.get(slot.componentName) ?? new Map<string, number>();
      byLoc.set(canonicalLoc, (byLoc.get(canonicalLoc) ?? 0) + 1);
      countsByName.set(slot.componentName, byLoc);
    }
  }
  return countsByName;
}

export function weaponCandidateLocations(
  weapon: IWeaponIdentityCandidate,
  weaponLocationById: Readonly<Record<string, string>> | undefined,
  manifest: CriticalSlotManifest | undefined,
  canonicalizeLocation: CanonicalLocationFn,
): readonly string[] {
  const id = candidateWeaponId(weapon);
  const out = new Set<string>();
  const rawLocations = [
    weapon.location,
    weapon.vehicleMountLocation,
    id.length > 0 ? weaponLocationById?.[id] : undefined,
    ...(id.length > 0 && manifest
      ? getManifestWeaponCriticalStatus(id, manifest, canonicalizeLocation)
          .locations
      : []),
  ];
  for (const raw of rawLocations) {
    const canonical = canonicalizeLocation(raw);
    if (canonical) out.add(canonical);
  }
  return Array.from(out);
}
