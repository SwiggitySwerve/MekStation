/** The table of hosted encounter links. Light: the server's start reads it. */
import type Database from 'better-sqlite3';

import { tableExists } from '@/services/persistence/sqliteSchema';
import { EncounterStatus } from '@/types/encounter/EncounterInterfaces';

export const HOSTED_ENCOUNTER_LINKS_TABLE = 'hosted_encounter_links';

/**
 * Match ids whose linked encounter this match has not completed, oldest link
 * first. Boot repair reads these; it never writes without terminal evidence.
 */
export function listUnfinishedHostedEncounterMatchIds(
  db: Database.Database,
): readonly string[] {
  if (!tableExists(db, HOSTED_ENCOUNTER_LINKS_TABLE)) return [];
  const rows = db
    .prepare(
      `SELECT link.match_id AS matchId
         FROM ${HOSTED_ENCOUNTER_LINKS_TABLE} AS link
         LEFT JOIN encounters AS encounter ON encounter.id = link.encounter_id
        WHERE encounter.id IS NULL
           OR encounter.status <> ?
           OR encounter.game_session_id IS NOT link.match_id
        ORDER BY link.linked_at, link.match_id`,
    )
    .all(EncounterStatus.Completed) as { matchId: string }[];
  return rows.map((row) => row.matchId);
}
