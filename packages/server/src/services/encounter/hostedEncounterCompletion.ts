/**
 * Completion half of the hosted encounter link. The match host graph imports
 * this module from `matchCompletion.ts`, so it must stay free of the
 * solo-battle and battle-opening modules `HostedEncounterLink.ts` uses.
 *
 * @spec openspec/changes/complete-encounters-without-page/tasks.md (section 4)
 * @spec openspec/specs/encounter-system/spec.md
 */
import type Database from 'better-sqlite3';

import { encounterTransitionError } from '@/services/encounter/EncounterLifecycle';
import { EncounterStatus, type IEncounter } from '@/types/encounter';

import { rowToEncounter } from './EncounterRepository.helpers';
import { writeEncounterStatus } from './encounterStatusWrite';

export const HOSTED_ENCOUNTER_LINKS_TABLE = 'hosted_encounter_links';

export type HostedEncounterCompletion =
  | 'unlinked'
  | 'completed'
  | 'already-completed';

export function tableExists(db: Database.Database, name: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(name);
}

export function readHostedEncounterRow(
  db: Database.Database,
  encounterId: string,
): IEncounter | null {
  if (!tableExists(db, 'encounters')) return null;
  const row = db
    .prepare('SELECT * FROM encounters WHERE id = ?')
    .get(encounterId) as Parameters<typeof rowToEncounter>[0] | undefined;
  return row ? rowToEncounter(row) : null;
}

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

/**
 * Complete the encounter linked to a match whose terminal result is durable.
 * The caller owns that evidence. Unlinked matches and an encounter already
 * completed by this match are no-ops that write nothing; any other refusal
 * throws.
 */
export function completeHostedEncounter(
  db: Database.Database,
  matchId: string,
): HostedEncounterCompletion {
  if (!tableExists(db, HOSTED_ENCOUNTER_LINKS_TABLE)) return 'unlinked';
  return db
    .transaction((): HostedEncounterCompletion => {
      const row = db
        .prepare(
          `SELECT encounter_id FROM ${HOSTED_ENCOUNTER_LINKS_TABLE} WHERE match_id=?`,
        )
        .get(matchId) as { encounter_id: string } | undefined;
      if (!row) return 'unlinked';
      const encounter = readHostedEncounterRow(db, row.encounter_id);
      if (!encounter) throw new Error('Hosted encounter is missing');
      if (
        encounter.status === EncounterStatus.Completed &&
        encounter.gameSessionId === matchId
      )
        return 'already-completed';
      const error = encounterTransitionError(
        encounter,
        EncounterStatus.Completed,
        matchId,
      );
      if (error) throw new Error(error);
      writeEncounterStatus(
        db,
        encounter.id,
        EncounterStatus.Completed,
        matchId,
      );
      return 'completed';
    })
    .immediate();
}
