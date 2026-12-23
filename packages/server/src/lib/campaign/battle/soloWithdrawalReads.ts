/**
 * Narrow reads for withdrawing a staged solo operation. The force and pilot
 * repositories have no lookup from a pilot to whatever still names it.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type Database from 'better-sqlite3';

/** Every force with a slot that seats this pilot. Requires the force tables. */
export function forcesSeatingPilot(
  db: Database.Database,
  pilotId: string,
): readonly string[] {
  return db
    .prepare(
      'SELECT DISTINCT force_id FROM force_assignments WHERE pilot_id = ? ORDER BY force_id',
    )
    .pluck()
    .all(pilotId) as string[];
}

/** Campaign persistence owns the roster-use query; withdrawal keeps this path. */
export { pilotsNamedByCampaigns } from '@/services/campaignPersistence/CampaignRosterPilotReads';
