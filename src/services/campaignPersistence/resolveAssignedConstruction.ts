/**
 * Server-trusted construction for one campaign roster assignment.
 *
 * The roster supplies only the reference, recorded source and assigned
 * revision. The returned JSON always comes from the server's own catalog or
 * library rows, never from a client payload. A missing, mismatched or
 * unreadable source returns null; no other revision or design substitutes.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import type Database from 'better-sqlite3';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { readCustomRevisionData } from '@/services/units/customCombatRevision';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { readUnitRevisionWithHeader } from '@/services/units/VersionRepository';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import {
  isUnitFamily,
  parseUnitReference,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

type AssignedUnit = Pick<
  IRosterUnitProjection,
  'unitRef' | 'unitSource' | 'sourceVersion'
>;

export function resolveAssignedConstruction(
  db: Database.Database,
  unit: AssignedUnit,
): string | null {
  const { unitRef, unitSource, sourceVersion } = unit;
  if (typeof unitRef !== 'string' || !unitRef) return null;
  try {
    // A malformed family reference throws; it resolves to nothing.
    if (!refMatchesRecordedSource(unitRef, unitSource)) return null;
    const { id, family = 'battlemechs' } = parseUnitReference(unitRef);
    return isCustomCombatReference(unitRef)
      ? resolveSavedRevision(db, id, family, sourceVersion)
      : resolveBuiltIn(unitRef, id);
  } catch {
    return null;
  }
}

/** The catalog index version is a collection label, not a design revision. */
function resolveBuiltIn(unitRef: string, id: string): string | null {
  const unit = getNodeCanonicalUnitService().getByIdSync(unitRef);
  return unit && unit.id === id ? JSON.stringify(unit) : null;
}

function resolveSavedRevision(
  db: Database.Database,
  libraryId: string,
  family: UnitFamily,
  version: unknown,
): string | null {
  if (!isSavedDesignVersion(version)) return null;
  const saved = readUnitRevisionWithHeader(db, libraryId, version);
  if (!saved) return null;
  const data = readCustomRevisionData(saved.revision, libraryId, version);
  if (!data) return null;
  const savedFamily = data.family ?? 'battlemechs';
  if (!isUnitFamily(savedFamily) || savedFamily !== family) return null;
  return JSON.stringify({
    ...data,
    id: libraryId,
    chassis: saved.chassis,
    variant: saved.variant,
  });
}
