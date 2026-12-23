import type Database from 'better-sqlite3';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';

import {
  matchesAssignment,
  readVerifiedAssignment,
} from './CampaignUnitConstructionStore';

/** Server only. The caller authorizes the campaign and selects the roster unit.
 * The assignment is independent of both the library and today's catalog.
 */
export function readAssignedDesign(
  campaignId: string,
  unit: AssignedDesignUnit,
  db?: Database.Database,
): AssignedDesignResult {
  const refused = (reason: string): AssignedDesignResult => ({
    kind: 'refused',
    message: `Assigned design for ${unit.unitId} ${reason}.`,
  });
  try {
    const verified = readVerifiedAssignment(
      db ?? getSQLiteService().getDatabase(),
      campaignId,
      unit.unitId,
    );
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
