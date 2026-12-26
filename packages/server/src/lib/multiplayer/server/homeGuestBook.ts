/**
 * The friends who joined through the home door, kept by game so that they keep
 * their player, and so their seat, after the door or the server is restarted.
 *
 * Their private keys stay with this computer: Export Data removes the rows
 * from the copy and an import keeps the ones that were here (`dataExport.ts`).
 */

import type Database from 'better-sqlite3';

import type {
  IHomeGuestBook,
  IKeptGuest,
} from '@/lib/multiplayer/server/IMatchStore';

const HOME_GUEST_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_home_guests (
    match_id        TEXT NOT NULL,
    player_id       TEXT NOT NULL,
    display_name    TEXT NOT NULL,
    public_key      TEXT NOT NULL,
    private_key     TEXT NOT NULL,
    session_digest  TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    last_joined_at  TEXT NOT NULL,
    PRIMARY KEY (match_id, player_id),
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
`;

/** The book in the match database. Its rows go when their match is deleted. */
export class SqliteHomeGuestBook implements IHomeGuestBook {
  private readonly db: Database.Database;

  /** Creates the table in a database that does not have it yet. */
  constructor(db: Database.Database) {
    this.db = db;
    db.exec(HOME_GUEST_SCHEMA_SQL);
  }

  /** The guest of this game whose newest session has this digest. */
  find(matchId: string, sessionDigest: string): IKeptGuest | undefined {
    return this.db
      .prepare(
        `SELECT player_id AS playerId, display_name AS displayName,
                public_key AS publicKey, private_key AS privateKey,
                session_digest AS sessionDigest
           FROM mp_home_guests WHERE match_id = ? AND session_digest = ?`,
      )
      .get(matchId, sessionDigest) as IKeptGuest | undefined;
  }

  /**
   * Adds the guest, or gives a kept one its new name and session. The keys
   * and `created_at` of a kept guest stay as they were.
   */
  keep(matchId: string, guest: IKeptGuest): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO mp_home_guests
           (match_id, player_id, display_name, public_key, private_key,
            session_digest, created_at, last_joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (match_id, player_id) DO UPDATE SET
           display_name = excluded.display_name,
           session_digest = excluded.session_digest,
           last_joined_at = excluded.last_joined_at`,
      )
      .run(
        matchId,
        guest.playerId,
        guest.displayName,
        guest.publicKey,
        guest.privateKey,
        guest.sessionDigest,
        now,
        now,
      );
  }

  /** Whether the player joined this game through the home door. */
  holds(matchId: string, playerId: string): boolean {
    return (
      this.db
        .prepare(
          'SELECT 1 FROM mp_home_guests WHERE match_id = ? AND player_id = ?',
        )
        .get(matchId, playerId) !== undefined
    );
  }
}

/** The dev store's book: gone with the process, like its matches. */
export class InMemoryHomeGuestBook implements IHomeGuestBook {
  private readonly guests = new Map<string, IKeptGuest>();

  /** The guest of this game whose newest session has this digest. */
  find(matchId: string, sessionDigest: string): IKeptGuest | undefined {
    return this.guests.get(JSON.stringify([matchId, sessionDigest]));
  }

  /** Adds the guest, or replaces what was kept for the same player. */
  keep(matchId: string, guest: IKeptGuest): void {
    for (const [key, kept] of Array.from(this.guests)) {
      const [game] = JSON.parse(key) as [string, string];
      if (game === matchId && kept.playerId === guest.playerId)
        this.guests.delete(key);
    }
    this.guests.set(JSON.stringify([matchId, guest.sessionDigest]), guest);
  }

  /** Whether the player joined this game through the home door. */
  holds(matchId: string, playerId: string): boolean {
    return Array.from(this.guests).some(
      ([key, kept]) =>
        kept.playerId === playerId &&
        (JSON.parse(key) as [string, string])[0] === matchId,
    );
  }
}
