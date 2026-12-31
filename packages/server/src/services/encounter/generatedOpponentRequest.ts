import type Database from 'better-sqlite3';

import { hashState } from '@/utils/events/hashUtils';

import { tableExists } from '../persistence/sqliteSchema';
import { getEncounterRepository } from './EncounterRepository';

/** Only the fields the request would replace, plus the battle's identity. */
function target(encounterId: string, forceId: string): string | undefined {
  const encounter = getEncounterRepository().getEncounterById(encounterId);
  if (!encounter) return;
  return hashState([
    encounterId,
    encounter.createdAt,
    encounter.gameSessionId,
    encounter.opponentForce,
    encounter.opForConfig,
    encounter.mapConfig,
    forceId,
  ]);
}

/**
 * The request to put a generated force on an encounter can arrive after
 * another window chose a new opponent or map, but before cleanup. Capture
 * the target in the force's creation transaction, without another round trip.
 */
export function prepareGeneratedOpponent(
  db: Database.Database,
  attemptId: string,
  encounterId: string,
  forceId: string,
): boolean {
  const expected = target(encounterId, forceId);
  if (!expected) return false;
  db.exec(`
    CREATE TABLE IF NOT EXISTS pending_opponents (
      attempt_id TEXT PRIMARY KEY,
      target TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS pending_opponent_withdrawn
    AFTER INSERT ON provisional_withdrawals
    BEGIN
      DELETE FROM pending_opponents WHERE attempt_id = NEW.attempt_id;
    END;
  `);
  db.prepare(
    'INSERT INTO pending_opponents (attempt_id, target) VALUES (?, ?)',
  ).run(attemptId, expected);
  return true;
}

/** Check and consume the request in the transaction that assigns the force. */
export function takeGeneratedOpponent(
  db: Database.Database,
  attemptId: string,
  encounterId: string,
  forceId: string,
): boolean {
  if (!tableExists(db, 'pending_opponents')) return false;
  const expected = target(encounterId, forceId);
  return (
    !!expected &&
    db
      .prepare(
        'DELETE FROM pending_opponents WHERE attempt_id = ? AND target = ?',
      )
      .run(attemptId, expected).changes === 1
  );
}
