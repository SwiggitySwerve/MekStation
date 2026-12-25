/**
 * Reads a saved coordinated outcome correction for the campaign launch gate.
 * Nothing writes these rows any more. A match store that holds one still
 * blocks the next launch until it is completed.
 */

import type Database from 'better-sqlite3';

import type { ICoordinatedCorrectionSaga } from '@/lib/multiplayer/server/history/CoordinatedCorrectionSagaTypes';

export const COORDINATED_CORRECTION_SAGA_TABLE =
  'mp_coordinated_correction_saga' as const;

const SAGA_COLUMNS = `match_id AS matchId, outcome_id AS outcomeId,
  outcome_version AS outcomeVersion, target_revision AS targetRevision,
  state, blocked_reason AS blockedReason, source_recorded_at AS sourceRecordedAt,
  manifest_sealed_at AS manifestSealedAt, target_recorded_at AS targetRecordedAt,
  updated_at AS updatedAt, candidate_branch_id AS candidateBranchId`;

/** The strict lookup below, with every read failure answered as "none". */
export function readCoordinatedCorrectionSagaByOutcomeId(
  matchDb: Database.Database,
  outcomeId: string,
): ICoordinatedCorrectionSaga | null {
  try {
    return readCoordinatedCorrectionSagaByOutcomeIdStrict(matchDb, outcomeId);
  } catch {
    return null;
  }
}

/**
 * The latest version saved for this outcome, or null. A store without the
 * table holds none; every other read failure throws. Never creates the table.
 */
export function readCoordinatedCorrectionSagaByOutcomeIdStrict(
  matchDb: Database.Database,
  outcomeId: string,
): ICoordinatedCorrectionSaga | null {
  const table = matchDb
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(COORDINATED_CORRECTION_SAGA_TABLE);
  if (table === undefined) return null;
  const row = matchDb
    .prepare(
      `SELECT ${SAGA_COLUMNS} FROM ${COORDINATED_CORRECTION_SAGA_TABLE}
        WHERE outcome_id = ?
        ORDER BY outcome_version DESC, updated_at DESC
        LIMIT 1`,
    )
    .get(outcomeId) as ICoordinatedCorrectionSaga | undefined;
  return row === undefined ? null : row;
}
