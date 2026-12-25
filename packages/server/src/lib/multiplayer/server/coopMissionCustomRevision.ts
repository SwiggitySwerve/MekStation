import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { readServerCustomCombatDefinitionVersion } from '@/services/units/serverCustomCombatDefinition';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

/** Library version each deploying custom unit launches from, by unit id. */
export type CoopPinnedCustomVersions = ReadonlyMap<string, number>;

export type CoopCustomRevisionResult =
  | { readonly kind: 'pinned'; readonly versions: CoopPinnedCustomVersions }
  | {
      readonly kind: 'refused';
      /** `unit-ref`: the request names another design than the roster. */
      readonly reason: 'unit-ref' | 'revision';
      readonly unitId: string;
      readonly message: string;
    };

/**
 * WHAT: the assigned revision of each deploying custom unit, read only from
 * the server-persisted campaign roster and proven readable now.
 * WHY: two units of one design can hold different revisions; the client's
 * registration state and bootstrap are never trusted for a version or,
 * when either side is custom, for the design reference.
 * A custom unit needs a provable revision. Built-ins use their own reader.
 */
export function pinCoopCustomRevisions(
  playerUnits: readonly IMatchUnitBootstrapEntry[],
  storedUnits: readonly IRosterUnitProjection[],
): CoopCustomRevisionResult {
  const versions = new Map<string, number>();
  for (const unit of playerUnits) {
    const matches = storedUnits.filter((entry) => entry.unitId === unit.unitId);
    const [stored, ...others] = matches;
    const custom = isCustomCombatReference(unit.unitRef);
    if (
      !stored ||
      others.length > 0 ||
      !refMatchesRecordedSource(unit.unitRef, stored.unitSource) ||
      ((custom ||
        (stored.unitRef !== undefined &&
          isCustomCombatReference(stored.unitRef))) &&
        stored.unitRef !== unit.unitRef)
    ) {
      return {
        kind: 'refused',
        reason: 'unit-ref',
        unitId: unit.unitId,
        message: `Deploying unit ${unit.unitId} does not match its campaign design.`,
      };
    }
    if (!custom) continue;
    const version: unknown = stored.sourceVersion;
    if (!isSavedDesignVersion(version)) {
      return {
        kind: 'refused',
        reason: 'revision',
        unitId: unit.unitId,
        message: `Deploying unit ${unit.unitId} has a malformed assigned revision.`,
      };
    }
    if (
      readServerCustomCombatDefinitionVersion(unit.unitRef, version) === null
    ) {
      return {
        kind: 'refused',
        reason: 'revision',
        unitId: unit.unitId,
        message: `Deploying unit ${unit.unitId} needs revision ${version}, which is unavailable.`,
      };
    }
    versions.set(unit.unitId, version);
  }
  return { kind: 'pinned', versions };
}

export function samePinnedCustomVersions(
  left: CoopPinnedCustomVersions,
  right: CoopPinnedCustomVersions,
): boolean {
  return (
    left.size === right.size &&
    Array.from(left).every(([unitId, version]) => right.get(unitId) === version)
  );
}
