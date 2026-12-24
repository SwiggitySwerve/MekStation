/**
 * The games joined on a friend's computer, kept in the match database so that
 * a restart goes on with them and the friend knows this player again.
 *
 * The session is a sign-in: Export Data leaves the rows out (`dataExport.ts`).
 */

import type Database from 'better-sqlite3';

export interface IAwayGameRow {
  readonly matchId: string;
  readonly kind: 'battle' | 'campaign';
  readonly host: string;
  readonly port: number;
  /** The `name=value` cookie the door gave. */
  readonly session: string;
  /** The only key whose entries are taken for this game; never replaced. */
  readonly recordKey: string | null;
  readonly displayName: string;
  readonly joinedAt: string;
  /** Set when nothing more will come. */
  readonly finishedAt: string | null;
}

const COLUMNS = `match_id AS matchId, kind, host, port, session,
  record_key AS recordKey, display_name AS displayName,
  joined_at AS joinedAt, finished_at AS finishedAt`;

export class AwayGameBook {
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS mp_away_games (
        match_id      TEXT PRIMARY KEY,
        kind          TEXT NOT NULL,
        host          TEXT NOT NULL,
        port          INTEGER NOT NULL,
        session       TEXT NOT NULL,
        record_key    TEXT,
        display_name  TEXT NOT NULL,
        joined_at     TEXT NOT NULL,
        finished_at   TEXT
      )`);
  }

  /** Newest first. */
  all(): readonly IAwayGameRow[] {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM mp_away_games ORDER BY joined_at DESC`)
      .all() as IAwayGameRow[];
  }

  find(matchId: string): IAwayGameRow | undefined {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM mp_away_games WHERE match_id = ?`)
      .get(matchId) as IAwayGameRow | undefined;
  }

  /** Adds a joined game, or gives it its new address and session. */
  keep(row: IAwayGameRow): void {
    this.db
      .prepare(
        `INSERT INTO mp_away_games
           (match_id, kind, host, port, session, record_key, display_name,
            joined_at, finished_at)
         VALUES (@matchId, @kind, @host, @port, @session, @recordKey,
                 @displayName, @joinedAt, @finishedAt)
         ON CONFLICT (match_id) DO UPDATE SET
           host = excluded.host, port = excluded.port,
           session = excluded.session, display_name = excluded.display_name,
           record_key = COALESCE(record_key, excluded.record_key),
           joined_at = excluded.joined_at, finished_at = NULL`,
      )
      .run(row);
  }

  finish(matchId: string): void {
    this.db
      .prepare('UPDATE mp_away_games SET finished_at = ? WHERE match_id = ?')
      .run(new Date().toISOString(), matchId);
  }

  /** The newest entry of a record kept here, or -1. */
  lastEntry(matchId: string): number {
    const row = this.db
      .prepare(
        'SELECT last_sequence AS last FROM mp_match_records WHERE match_id = ?',
      )
      .get(matchId) as { last: number } | undefined;
    return row?.last ?? -1;
  }
}
