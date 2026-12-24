/**
 * Dedicated live critical-slot & legacy name-only weapon identity helper (CJ-2).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TWGameManager.java:20885-20906`: a critical hit disables only `cs.getMount()`,
 *   never healthy sibling mounts sharing a display name.
 * - `Mounted.java:763-771`: mount readiness checks `!destroyed && !missing && !jammed`.
 */

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { itemAt } from '@/utils/indexed';

import {
  buildEffectiveRosterForWeapon,
  candidateWeaponId,
  candidateWeaponName,
  collectDestroyedManifestWeaponNames,
  collectDestroyedNameOnlyManifestLocations,
  deriveWeaponRosterFromManifest,
  getManifestWeaponCriticalStatus,
  hasExactDestroyedEntry,
  resolveLiveWeaponLegalityRoster,
  weaponCandidateLocations,
  type CanonicalLocationFn,
  type IManifestWeaponCriticalStatus,
  type IWeaponIdentityCandidate,
} from './criticalWeaponManifestStatus';

export {
  buildEffectiveRosterForWeapon,
  deriveWeaponRosterFromManifest,
  getManifestWeaponCriticalStatus,
  hasExactDestroyedEntry,
  resolveLiveWeaponLegalityRoster,
  type IManifestWeaponCriticalStatus,
  type IWeaponIdentityCandidate,
};

export type LegacyNameOnlyMatchPolicy =
  | 'counted-budget'
  | 'unambiguous-only'
  | 'exact-id-only'
  | 'legacy-broadcast';

export interface ILegacyWeaponEntriesAnalysis {
  readonly exactWeaponIds: ReadonlySet<string>;
  readonly nameOnlyCounts: ReadonlyMap<string, number>;
  readonly manifestAccountedCounts: ReadonlyMap<string, number>;
  readonly remainingNameOnlyCounts: ReadonlyMap<string, number>;
  readonly ambiguousNames: ReadonlySet<string>;
}

export interface ILegacyWeaponLegalityMatchSets {
  readonly criticalLegacyIds: ReadonlySet<string>;
  readonly equipmentLegacyIds: ReadonlySet<string>;
}

/**
 * Separate exact installation-ID entries from legacy display-name entries,
 * credit un-ID'd manifest-destroyed mounts, and flag ambiguous legacy names.
 */
export function analyzeLegacyNameOnlyWeaponEntries(input: {
  readonly entries: readonly string[] | undefined;
  readonly roster: readonly IWeaponIdentityCandidate[];
  readonly manifest?: CriticalSlotManifest;
  readonly destroyedLocations?: readonly string[];
  readonly weaponLocationById?: Readonly<Record<string, string>>;
  readonly canonicalizeLocation?: CanonicalLocationFn;
}): ILegacyWeaponEntriesAnalysis {
  const exactWeaponIds = new Set<string>();
  const nameOnlyCounts = new Map<string, number>();
  const manifestAccountedCounts = new Map<string, number>();
  const remainingNameOnlyCounts = new Map<string, number>();
  const ambiguousNames = new Set<string>();

  if (!input.entries || input.entries.length === 0) {
    return {
      exactWeaponIds,
      nameOnlyCounts,
      manifestAccountedCounts,
      remainingNameOnlyCounts,
      ambiguousNames,
    };
  }

  const canonicalize: CanonicalLocationFn =
    input.canonicalizeLocation ?? ((loc) => loc ?? undefined);
  const rosterIdSet = new Set<string>();
  const rosterNameById = new Map<string, string>();
  const rosterNames = new Set<string>();

  for (const weapon of input.roster) {
    const id = candidateWeaponId(weapon);
    const name = candidateWeaponName(weapon);
    if (id.length > 0) rosterIdSet.add(id);
    if (name !== undefined) {
      rosterNames.add(name);
      if (id.length > 0) rosterNameById.set(id, name);
    }
  }
  for (const slots of Object.values(input.manifest ?? {})) {
    for (const slot of slots) {
      if (typeof slot.weaponId === 'string' && slot.weaponId.length > 0) {
        rosterIdSet.add(slot.weaponId);
      }
    }
  }

  for (const entry of input.entries) {
    if (rosterIdSet.has(entry)) exactWeaponIds.add(entry);
    else if (rosterNames.has(entry)) {
      nameOnlyCounts.set(entry, (nameOnlyCounts.get(entry) ?? 0) + 1);
    }
  }

  const manifestDestroyedById = collectDestroyedManifestWeaponNames(
    input.manifest,
  );
  for (const [destroyedId, slotName] of manifestDestroyedById.entries()) {
    if (exactWeaponIds.has(destroyedId)) continue;
    const creditedNames = new Set<string>();
    if (nameOnlyCounts.has(slotName)) creditedNames.add(slotName);
    const rosterName = rosterNameById.get(destroyedId);
    if (rosterName !== undefined && nameOnlyCounts.has(rosterName)) {
      creditedNames.add(rosterName);
    }
    for (const name of creditedNames) {
      manifestAccountedCounts.set(
        name,
        (manifestAccountedCounts.get(name) ?? 0) + 1,
      );
    }
  }

  const destroyedLocSet = new Set(
    (input.destroyedLocations ?? [])
      .map(canonicalize)
      .filter((loc): loc is string => loc !== undefined),
  );
  const nameOnlyManifestLocs = collectDestroyedNameOnlyManifestLocations(
    input.manifest,
    canonicalize,
  );

  for (const [name, count] of nameOnlyCounts.entries()) {
    const remaining = Math.max(
      0,
      count - (manifestAccountedCounts.get(name) ?? 0),
    );
    if (remaining <= 0) continue;
    remainingNameOnlyCounts.set(name, remaining);

    const eligible = input.roster.filter((weapon) => {
      const id = candidateWeaponId(weapon);
      return (
        candidateWeaponName(weapon) === name &&
        (id.length === 0 ||
          (!exactWeaponIds.has(id) && !manifestDestroyedById.has(id)))
      );
    });
    if (eligible.length <= remaining) continue;

    const hintLocations = nameOnlyManifestLocs.get(name);
    const hinted = eligible.filter((weapon) =>
      weaponCandidateLocations(
        weapon,
        input.weaponLocationById,
        input.manifest,
        canonicalize,
      ).some(
        (loc) => (hintLocations?.get(loc) ?? 0) > 0 || destroyedLocSet.has(loc),
      ),
    );
    if (hinted.length === 0 || hinted.length !== remaining) {
      ambiguousNames.add(name);
    }
  }

  return {
    exactWeaponIds,
    nameOnlyCounts,
    manifestAccountedCounts,
    remainingNameOnlyCounts,
    ambiguousNames,
  };
}

function resolveLegacyNameOnlyDestroyedWeaponIds(input: {
  readonly entries: readonly string[] | undefined;
  readonly roster: readonly IWeaponIdentityCandidate[];
  readonly rosterKnownComplete: boolean;
  readonly policy: LegacyNameOnlyMatchPolicy;
  readonly manifest?: CriticalSlotManifest;
  readonly destroyedLocations?: readonly string[];
  readonly weaponLocationById?: Readonly<Record<string, string>>;
  readonly canonicalizeLocation: CanonicalLocationFn;
}): ReadonlySet<string> {
  const matchedIds = new Set<string>();
  if (
    input.policy === 'exact-id-only' ||
    !input.entries?.length ||
    input.roster.length === 0
  ) {
    return matchedIds;
  }

  const analysis = analyzeLegacyNameOnlyWeaponEntries(input);
  if (input.policy === 'legacy-broadcast') {
    for (const weapon of input.roster) {
      const name = candidateWeaponName(weapon);
      if (name !== undefined && analysis.nameOnlyCounts.has(name)) {
        matchedIds.add(candidateWeaponId(weapon));
      }
    }
    return matchedIds;
  }

  const manifestDestroyedById = collectDestroyedManifestWeaponNames(
    input.manifest,
  );
  const destroyedLocSet = new Set(
    (input.destroyedLocations ?? [])
      .map(input.canonicalizeLocation)
      .filter((loc): loc is string => loc !== undefined),
  );
  const nameOnlyManifestLocs = collectDestroyedNameOnlyManifestLocations(
    input.manifest,
    input.canonicalizeLocation,
  );

  for (const [
    name,
    remainingBudget,
  ] of analysis.remainingNameOnlyCounts.entries()) {
    const eligible = input.roster.filter((weapon) => {
      const id = candidateWeaponId(weapon);
      return (
        candidateWeaponName(weapon) === name &&
        (id.length === 0 ||
          (!analysis.exactWeaponIds.has(id) && !manifestDestroyedById.has(id)))
      );
    });
    if (eligible.length === 0) continue;

    const manifestHintCounts = nameOnlyManifestLocs.get(name);
    const priorityManifestHit: IWeaponIdentityCandidate[] = [];
    const priorityDestroyedLocation: IWeaponIdentityCandidate[] = [];
    const priorityIntact: IWeaponIdentityCandidate[] = [];

    for (const weapon of eligible) {
      const locs = weaponCandidateLocations(
        weapon,
        input.weaponLocationById,
        input.manifest,
        input.canonicalizeLocation,
      );
      if (locs.some((loc) => (manifestHintCounts?.get(loc) ?? 0) > 0)) {
        priorityManifestHit.push(weapon);
      } else if (locs.some((loc) => destroyedLocSet.has(loc))) {
        priorityDestroyedLocation.push(weapon);
      } else {
        priorityIntact.push(weapon);
      }
    }

    if (input.policy === 'unambiguous-only') {
      if (!input.rosterKnownComplete) continue;
      if (eligible.length <= remainingBudget) {
        for (const weapon of eligible)
          matchedIds.add(candidateWeaponId(weapon));
        continue;
      }
      const disambiguated = [
        ...priorityManifestHit,
        ...priorityDestroyedLocation,
      ];
      if (disambiguated.length > 0 && disambiguated.length <= remainingBudget) {
        for (const weapon of disambiguated) {
          matchedIds.add(candidateWeaponId(weapon));
        }
      }
      continue;
    }

    const prioritized = [
      ...priorityManifestHit,
      ...priorityDestroyedLocation,
      ...priorityIntact,
    ];
    const takeCount = Math.min(remainingBudget, prioritized.length);
    for (let i = 0; i < takeCount; i++) {
      matchedIds.add(candidateWeaponId(itemAt(prioritized, i)));
    }
  }

  return matchedIds;
}

export function buildLegacyWeaponLegalityMatchSets(input: {
  readonly weaponsDestroyed: readonly string[] | undefined;
  readonly destroyedEquipment: readonly string[] | undefined;
  readonly manifest: CriticalSlotManifest | undefined;
  readonly destroyedLocations: readonly string[] | undefined;
  readonly weaponLocationById: Readonly<Record<string, string>> | undefined;
  readonly roster: readonly IWeaponIdentityCandidate[];
  readonly rosterKnownComplete: boolean;
  readonly policy: LegacyNameOnlyMatchPolicy;
  readonly canonicalizeLocation: CanonicalLocationFn;
}): ILegacyWeaponLegalityMatchSets {
  return {
    criticalLegacyIds: resolveLegacyNameOnlyDestroyedWeaponIds({
      entries: input.weaponsDestroyed,
      roster: input.roster,
      rosterKnownComplete: input.rosterKnownComplete,
      policy: input.policy,
      manifest: input.manifest,
      destroyedLocations: input.destroyedLocations,
      weaponLocationById: input.weaponLocationById,
      canonicalizeLocation: input.canonicalizeLocation,
    }),
    equipmentLegacyIds: resolveLegacyNameOnlyDestroyedWeaponIds({
      entries: input.destroyedEquipment,
      roster: input.roster,
      rosterKnownComplete: input.rosterKnownComplete,
      policy: input.policy,
      manifest: input.manifest,
      destroyedLocations: input.destroyedLocations,
      weaponLocationById: input.weaponLocationById,
      canonicalizeLocation: input.canonicalizeLocation,
    }),
  };
}
