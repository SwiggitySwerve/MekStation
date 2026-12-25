import type {
  ForcePosition,
  ForceStatus,
  ForceType,
  IAssignment,
  IForce,
} from '@/types/force';

import { getSQLiteService } from '../persistence/SQLiteService';
import {
  type AssignmentRow,
  type CalculatedUnitStats,
  type ForceRow,
  type ForceStatsResolutionOptions,
  type MissingUnitStats,
  calculateStats,
  calculateUnitStats,
  readSavedDesigns,
} from './ForceRepository.helpers';

function rowToAssignment(row: AssignmentRow): IAssignment {
  return {
    id: row.id,
    pilotId: row.pilot_id,
    unitId: row.unit_id,
    position: row.position as ForcePosition,
    slot: row.slot,
    notes: row.notes ?? undefined,
    ...(row.roster_unit_id ? { rosterUnitId: row.roster_unit_id } : {}),
    ...(row.campaign_id ? { campaignId: row.campaign_id } : {}),
  };
}

/**
 * Forces for their rows, in the same order. Slots and child forces of all rows
 * are read together, and each different unit is worked out once.
 */
export function hydrateForces(
  rows: readonly ForceRow[],
  options: ForceStatsResolutionOptions = {},
): IForce[] {
  if (rows.length === 0) return [];
  const db = getSQLiteService().getDatabase();
  const forceIds = JSON.stringify(rows.map((row) => row.id));

  const slotRows = db
    .prepare(
      `SELECT * FROM force_assignments
       WHERE force_id IN (SELECT value FROM json_each(?))
       ORDER BY slot, rowid`,
    )
    .all(forceIds) as AssignmentRow[];
  const slots = new Map(rows.map((row) => [row.id, [] as IAssignment[]]));
  for (const row of slotRows) {
    slots.get(row.force_id)?.push(rowToAssignment(row));
  }
  const savedDesigns = readSavedDesigns(
    slotRows.flatMap(({ unit_id }) => unit_id ?? []),
  );
  const childRows = db
    .prepare(
      `SELECT id, parent_id FROM forces
       WHERE parent_id IN (SELECT value FROM json_each(?))
       ORDER BY rowid`,
    )
    .all(forceIds) as Array<{ id: string; parent_id: string }>;
  const childIds = new Map(rows.map((row) => [row.id, [] as string[]]));
  for (const row of childRows) childIds.get(row.parent_id)?.push(row.id);

  const unitStats = new Map<string, CalculatedUnitStats | MissingUnitStats>();
  const statsOf = (unitId: string): CalculatedUnitStats | MissingUnitStats => {
    let stats = unitStats.get(unitId);
    if (stats === undefined) {
      stats = calculateUnitStats(unitId, options, savedDesigns);
      unitStats.set(unitId, stats);
    }
    return stats;
  };

  return rows.map((row) => {
    const assignments = slots.get(row.id) ?? [];
    return {
      id: row.id,
      name: row.name,
      forceType: row.force_type as ForceType,
      status: row.status as ForceStatus,
      affiliation: row.affiliation ?? undefined,
      parentId: row.parent_id ?? undefined,
      childIds: childIds.get(row.id) ?? [],
      assignments,
      stats: calculateStats(assignments, options, statsOf),
      description: row.description ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}
