/** @spec openspec/specs/encounter-system/spec.md */
import type Database from 'better-sqlite3';

import type { EncounterStatus } from '@/types/encounter';

/**
 * The single encounter status/session row write. Callers decide policy with
 * `encounterTransitionError` first and run this inside their transaction.
 * Throws when the row is gone, so a caller never reports a write that missed.
 */
export function writeEncounterStatus(
  db: Database.Database,
  encounterId: string,
  status: EncounterStatus,
  gameSessionId: string | null,
  updatedAt: string = new Date().toISOString(),
): void {
  const result = db
    .prepare(
      'UPDATE encounters SET status = ?, game_session_id = ?, updated_at = ? WHERE id = ?',
    )
    .run(status, gameSessionId, updatedAt, encounterId);
  if (result.changes !== 1) throw new Error('Encounter not found');
}
