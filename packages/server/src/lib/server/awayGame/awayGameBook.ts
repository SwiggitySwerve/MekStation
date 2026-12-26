/**
 * The games joined on a friend's computer, kept in the match database so that
 * a restart goes on with them and the friend knows this player again.
 *
 * The session is a sign-in: Export Data empties it (`dataExport.ts`). A
 * campaign's copy has a table of its own, because it is large.
 */

import type Database from 'better-sqlite3';

import type { IMatchRecordEntry } from '@/lib/multiplayer/server/matchRecordTypes';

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
      );
      CREATE TABLE IF NOT EXISTS mp_away_campaigns (
        match_id      TEXT PRIMARY KEY,
        kept_at       TEXT NOT NULL,
        record_json   TEXT NOT NULL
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

  /** Replaces the kept copy of a campaign. */
  keepCampaign(matchId: string, recordJson: string): void {
    this.db
      .prepare(
        `INSERT INTO mp_away_campaigns (match_id, kept_at, record_json)
         VALUES (?, ?, ?)
         ON CONFLICT (match_id) DO UPDATE SET
           kept_at = excluded.kept_at, record_json = excluded.record_json`,
      )
      .run(matchId, new Date().toISOString(), recordJson);
  }

  campaign(
    matchId: string,
  ): { readonly keptAt: string; readonly recordJson: string } | undefined {
    return this.db
      .prepare(
        `SELECT kept_at AS keptAt, record_json AS recordJson
           FROM mp_away_campaigns WHERE match_id = ?`,
      )
      .get(matchId) as { keptAt: string; recordJson: string } | undefined;
  }

  campaignKeptAt(matchId: string): string | null {
    const row = this.db
      .prepare('SELECT kept_at FROM mp_away_campaigns WHERE match_id = ?')
      .get(matchId) as { kept_at: string } | undefined;
    return row?.kept_at ?? null;
  }

  /** The newest entry of a record kept here; its digest is null if it is gone. */
  lastEntry(matchId: string): Pick<IMatchRecordEntry, 'sequence' | 'digest'> {
    const row = this.db
      .prepare(
        `SELECT r.last_sequence AS sequence, e.digest
           FROM mp_match_records r LEFT JOIN mp_match_events e
             ON e.match_id = r.match_id AND e.sequence = r.last_sequence
          WHERE r.match_id = ?`,
      )
      .get(matchId) as
      | Pick<IMatchRecordEntry, 'sequence' | 'digest'>
      | undefined;
    return row ?? { sequence: -1, digest: null };
  }
}
