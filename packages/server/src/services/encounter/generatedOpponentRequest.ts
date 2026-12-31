import type Database from 'better-sqlite3';

import type { IEncounter } from '@/types/encounter';

import { generatedOpponentTarget } from '@/services/encounter/generatedOpponentTarget';
import { hashState } from '@/utils/events/hashUtils';

import { tableExists } from '../persistence/sqliteSchema';

/** Bind this force to the page's original target, even if its first POST was delayed. */
export function prepareGeneratedOpponent(
  db: Database.Database,
  attemptId: string,
  expected: string,
  forceId: string,
): void {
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
  ).run(attemptId, hashState([expected, forceId]));
}

/** Check and consume the request in the transaction that assigns the force. */
export function takeGeneratedOpponent(
  db: Database.Database,
  attemptId: string,
  encounter: IEncounter,
  forceId: string,
): boolean {
  if (!tableExists(db, 'pending_opponents')) return false;
  const expected = hashState([generatedOpponentTarget(encounter), forceId]);
  return (
    db
      .prepare(
        'DELETE FROM pending_opponents WHERE attempt_id = ? AND target = ?',
      )
      .run(attemptId, expected).changes === 1
  );
}
