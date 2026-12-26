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

import { HomeDeviceBook } from './homeDeviceBook';

type StoredGuest = IKeptGuest & { readonly lastJoinedAt: string };
type GuestName = Pick<IKeptGuest, 'playerId' | 'displayName'>;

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

const READ_GUEST = `SELECT player_id AS playerId, display_name AS displayName,
                public_key AS publicKey, private_key AS privateKey,
                session_digest AS sessionDigest, last_joined_at AS lastJoinedAt
           FROM mp_home_guests WHERE match_id = ?`;

/** The book in the match database. Its rows go when their match is deleted. */
export class SqliteHomeGuestBook
  extends HomeDeviceBook
  implements IHomeGuestBook
{
  private readonly db: Database.Database;

  /** Creates the table in a database that does not have it yet. */
  constructor(db: Database.Database) {
    super(db);
    this.db = db;
    db.exec(HOME_GUEST_SCHEMA_SQL);
  }

  /** The guest of this game whose newest session has this digest. */
  find(matchId: string, sessionDigest: string): StoredGuest | undefined {
    if (!sessionDigest) return undefined;
    return this.db
      .prepare(`${READ_GUEST} AND session_digest = ?`)
      .get(matchId, sessionDigest) as StoredGuest | undefined;
  }

  findPlayer(matchId: string, playerId: string): StoredGuest | undefined {
    return this.db
      .prepare(`${READ_GUEST} AND player_id = ?`)
      .get(matchId, playerId) as StoredGuest | undefined;
  }

  protected clearSession(matchId: string, playerId: string): void {
    this.db
      .prepare(
        "UPDATE mp_home_guests SET session_digest = '' WHERE match_id = ? AND player_id = ?",
      )
      .run(matchId, playerId);
  }

  list(matchId: string): GuestName[] {
    return this.db
      .prepare(
        `SELECT player_id AS playerId, display_name AS displayName
       FROM mp_home_guests WHERE match_id = ? ORDER BY rowid`,
      )
      .all(matchId) as GuestName[];
  }

  /**
   * Adds the guest, or gives a kept one its new name and session. The keys
   * and `created_at` of a kept guest stay as they were.
   */
  protected writeGuest(matchId: string, guest: IKeptGuest, now: string): void {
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
export class InMemoryHomeGuestBook
  extends HomeDeviceBook
  implements IHomeGuestBook
{
  private readonly games = new Map<string, Map<string, StoredGuest>>();

  find(matchId: string, sessionDigest: string): StoredGuest | undefined {
    if (!sessionDigest) return undefined;
    return [...(this.games.get(matchId)?.values() ?? [])].find(
      (guest) => guest.sessionDigest === sessionDigest,
    );
  }

  findPlayer(matchId: string, playerId: string): StoredGuest | undefined {
    return this.games.get(matchId)?.get(playerId);
  }

  list(matchId: string): GuestName[] {
    return [...(this.games.get(matchId)?.values() ?? [])].map(
      ({ playerId, displayName }) => ({ playerId, displayName }),
    );
  }

  protected clearSession(matchId: string, playerId: string): void {
    const guest = this.findPlayer(matchId, playerId);
    if (guest)
      this.games.get(matchId)?.set(playerId, { ...guest, sessionDigest: '' });
  }

  protected writeGuest(
    matchId: string,
    guest: IKeptGuest,
    lastJoinedAt: string,
  ): void {
    const game = this.games.get(matchId) ?? new Map<string, StoredGuest>();
    game.set(guest.playerId, {
      ...(game.get(guest.playerId) ?? guest),
      displayName: guest.displayName,
      sessionDigest: guest.sessionDigest,
      lastJoinedAt,
    });
    this.games.set(matchId, game);
  }

  holds(matchId: string, playerId: string): boolean {
    return this.findPlayer(matchId, playerId) !== undefined;
  }
}
