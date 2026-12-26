/**
 * Which finished matches the Replay Library already has. A row with `saved_at`
 * means the replay was written once, so one the player deletes is not written
 * again. A row without it is a closed match that has no ending, so there is
 * nothing to save. The rows go with their match.
 */
import type Database from 'better-sqlite3';

import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

const MATCH_REPLAY_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_match_replays (
    match_id  TEXT PRIMARY KEY,
    saved_at  TEXT,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
`;

/** Whether an event of the match `alias` names ends the battle. */
export const hasGameEndedSql = (alias: string): string => `EXISTS (
      SELECT 1 FROM mp_match_events AS e
      WHERE e.match_id = ${alias}.match_id
        AND CASE WHEN json_valid(e.event_json)
          THEN json_extract(e.event_json, '$.type') END
          = '${GameEventType.GameEnded}'
    )`;

/**
 * Completed matches without a row; `ended` says one of their events ends them.
 * A record kept from another device is left out: it is saved from the names it
 * carries (`awayGame/keptReplay.ts`), which its match row here does not have.
 */
export const UNCHECKED_SQL = `
  SELECT m.match_id AS matchId,
    ${hasGameEndedSql('m')} AS ended
  FROM mp_matches AS m
  WHERE m.status = 'completed'
    AND NOT EXISTS (
      SELECT 1 FROM mp_match_replays AS r WHERE r.match_id = m.match_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM mp_match_records AS k
      WHERE k.match_id = m.match_id AND k.kept_from IS NOT NULL
    )
`;

export class MatchReplayMarks {
  /** Creates the table when the database has none. */
  constructor(private readonly db: Database.Database) {
    db.exec(MATCH_REPLAY_SCHEMA_SQL);
  }

  /** Whether this match's replay has been written. */
  isSaved(matchId: string): boolean {
    return (
      this.db
        .prepare(
          'SELECT 1 FROM mp_match_replays WHERE match_id = ? AND saved_at IS NOT NULL',
        )
        .get(matchId) !== undefined
    );
  }

  /** Records that the replay was written now. */
  markSaved(matchId: string): void {
    this.db
      .prepare(
        `INSERT INTO mp_match_replays (match_id, saved_at) VALUES (?, ?)
         ON CONFLICT (match_id) DO UPDATE SET saved_at = excluded.saved_at`,
      )
      .run(matchId, new Date().toISOString());
  }

  /** Records that a closed match has no battle to save; keeps a saved mark. */
  markNothingToSave(matchId: string): void {
    this.db
      .prepare('INSERT OR IGNORE INTO mp_match_replays (match_id) VALUES (?)')
      .run(matchId);
  }

  /**
   * The completed matches with neither mark. Reads event types inside SQLite
   * only; a match that gets a mark is not read again.
   */
  listUnchecked(): readonly {
    readonly matchId: string;
    readonly ended: boolean;
  }[] {
    return (
      this.db.prepare(UNCHECKED_SQL).all() as {
        matchId: string;
        ended: number;
      }[]
    ).map(({ matchId, ended }) => ({ matchId, ended: ended === 1 }));
  }
}
