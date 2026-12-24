import type Database from 'better-sqlite3';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  AssignedDesignRequest,
  AssignedDesignResult,
} from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';

import {
  digestOf,
  matchesAssignment,
  readReplacedConstruction,
  readVerifiedAssignment,
} from './CampaignUnitConstructionStore';
import { resolveAssignedConstruction } from './resolveAssignedConstruction';

/**
 * The built-in design a battle recorded by digest, for a unit since refitted
 * to a custom one: the copy kept at the refit or, for a refit before copies
 * were kept, the catalog's design. Either counts only when it hashes to that
 * digest.
 */
function readEarlierDesign(
  db: Database.Database,
  campaignId: string,
  { unitId, unitRef, unitSource, digest }: AssignedDesignRequest,
): ReturnType<typeof readVerifiedAssignment> {
  if (!digest || !unitRef || unitSource === 'custom') return null;
  let record = readReplacedConstruction(db, campaignId, unitId);
  if (!record) {
    const data = resolveAssignedConstruction(db, { unitRef });
    if (data === null) return null;
    record = { campaignId, unitId, unitRef, unitSource: 'canonical', data };
  }
  return digestOf(record) === digest ? { record, digest } : null;
}

/** Server only. The caller authorizes the campaign and selects the roster unit.
 * The assignment is independent of both the library and today's catalog. A
 * request that names a recorded digest may also find the unit's earlier design.
 */
export function readAssignedDesign(
  campaignId: string,
  unit: AssignedDesignRequest,
  db?: Database.Database,
): AssignedDesignResult {
  const refused = (reason: string): AssignedDesignResult => ({
    kind: 'refused',
    message: `Assigned design for ${unit.unitId} ${reason}.`,
  });
  try {
    const handle = db ?? getSQLiteService().getDatabase();
    const current = readVerifiedAssignment(handle, campaignId, unit.unitId);
    const verified =
      (current?.record.unitSource === 'custom' &&
        readEarlierDesign(handle, campaignId, unit)) ||
      current;
    if (!verified) {
      if (
        unit.unitRef &&
        unit.unitSource === 'custom' &&
        refMatchesRecordedSource(unit.unitRef, unit.unitSource) &&
        unit.sourceVersion === undefined
      )
        return refused(
          'has no saved version. Select a verified revision before using this unit',
        );
      return { kind: 'unbound' };
    }
    const { record, digest } = verified;
    if (!matchesAssignment(record, unit))
      return refused('does not match the roster');

    const design = JSON.parse(record.data);
    if (!matchesAssignedConstruction(record.unitRef, record.unitSource, design))
      return refused('has an inconsistent design identity');
    if (record.unitSource === 'custom')
      return { kind: 'bound', unitSource: 'custom', design, digest };
    // Use the catalog contract without losing fields to schema projection.
    parseUnit(design, record.unitRef);
    return {
      kind: 'bound',
      unitSource: 'canonical',
      design: design as IFullUnit,
      digest,
    };
  } catch {
    return refused('could not be verified');
  }
}
