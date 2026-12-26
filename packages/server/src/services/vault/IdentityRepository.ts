/**
 * Identity Repository
 *
 * Handles persistence of vault identities to SQLite (server-side).
 */

import type { IStoredIdentity } from '@/types/vault';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { getSQLiteService } from '@/services/persistence';

/** Not a row from Export Data, which leaves the keys out (`dataExport.ts`). */
const HAS_KEY = "encrypted_private_key <> '{}'";

/**
 * Repository for vault identity persistence
 */
export class IdentityRepository {
  private initialized = false;

  /**
   * Initialize the repository (ensure table exists)
   */
  readonly initialize = async (): Promise<void> => {
    if (this.initialized) return;

    const database = getSQLiteService();
    await database.initialize();

    database.getDatabase().exec(`
      CREATE TABLE IF NOT EXISTS vault_identities (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        public_key TEXT NOT NULL,
        encrypted_private_key TEXT NOT NULL,
        friend_code TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        avatar TEXT,
        is_active INTEGER DEFAULT 0
      );
      
      CREATE INDEX IF NOT EXISTS idx_vault_identities_friend_code 
        ON vault_identities(friend_code);
    `);

    this.initialized = true;
  };

  readonly save = async (identity: IStoredIdentity): Promise<void> => {
    await this.initialize();
    this.insert(identity);
  };

  private insert(identity: IStoredIdentity): void {
    const database = getSQLiteService().getDatabase();

    const stmt = database.prepare(`
      INSERT INTO vault_identities (
        id, display_name, public_key, encrypted_private_key, 
        friend_code, created_at, avatar, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      identity.id,
      identity.displayName,
      identity.publicKey,
      JSON.stringify(identity.encryptedPrivateKey),
      identity.friendCode,
      identity.createdAt,
      identity.avatar || null,
      1, // New identity is active by default
    );
  }

  /**
   * Save this device's first identity and make it the active one. False, with
   * nothing changed, when there is one already, also one saved since the caller
   * looked. Rows that came with imported data and without their key stay, but
   * nobody can sign in with them, so they do not count.
   */
  readonly saveFirst = async (identity: IStoredIdentity): Promise<boolean> => {
    if (await this.hasIdentity()) return false;
    const database = getSQLiteService().getDatabase();
    const saveOnlyOne = database.transaction((): boolean => {
      if (this.countWithKey() > 0) return false;
      database.exec('UPDATE vault_identities SET is_active = 0');
      this.insert(identity);
      return true;
    });
    return saveOnlyOne.immediate();
  };

  readonly getActive = async (): Promise<IStoredIdentity | null> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    const row = database
      .prepare(
        `SELECT * FROM vault_identities WHERE is_active = 1 AND ${HAS_KEY} LIMIT 1`,
      )
      .get() as StoredIdentityRow | undefined;

    return row ? this.rowToIdentity(row) : null;
  };

  readonly getById = async (id: string): Promise<IStoredIdentity | null> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    const row = database
      .prepare('SELECT * FROM vault_identities WHERE id = ?')
      .get(id) as StoredIdentityRow | undefined;

    return row ? this.rowToIdentity(row) : null;
  };

  readonly getByFriendCode = async (
    friendCode: string,
  ): Promise<IStoredIdentity | null> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    const row = database
      .prepare('SELECT * FROM vault_identities WHERE friend_code = ?')
      .get(friendCode.toUpperCase()) as StoredIdentityRow | undefined;

    return row ? this.rowToIdentity(row) : null;
  };

  readonly getAll = async (): Promise<IStoredIdentity[]> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    const rows = database
      .prepare('SELECT * FROM vault_identities ORDER BY created_at DESC')
      .all() as StoredIdentityRow[];

    return rows.map((row) => this.rowToIdentity(row));
  };

  /**
   * Set an identity as active (deactivates others)
   */
  readonly setActive = async (id: string): Promise<void> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    const activate = database.transaction(() => {
      database.exec('UPDATE vault_identities SET is_active = 0');
      database
        .prepare('UPDATE vault_identities SET is_active = 1 WHERE id = ?')
        .run(id);
    });
    activate.immediate();
  };

  /**
   * Update identity display name or avatar
   */
  readonly update = async (
    id: string,
    updates: { displayName?: string; avatar?: string },
  ): Promise<void> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    const sets: string[] = [];
    const values: (string | null)[] = [];

    if (updates.displayName !== undefined) {
      sets.push('display_name = ?');
      values.push(updates.displayName);
    }

    if (updates.avatar !== undefined) {
      sets.push('avatar = ?');
      values.push(updates.avatar || null);
    }

    if (sets.length === 0) return;

    values.push(id);
    database
      .prepare(`UPDATE vault_identities SET ${sets.join(', ')} WHERE id = ?`)
      .run(...values);
  };

  /** Keep the same private key in another form: locked, or without a password. */
  readonly replaceStoredKey = async (
    id: string,
    key: IStoredIdentity['encryptedPrivateKey'],
  ): Promise<void> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();
    // An open key must not stay readable in the space its row leaves free.
    database.pragma('secure_delete = ON');
    database
      .prepare(
        'UPDATE vault_identities SET encrypted_private_key = ? WHERE id = ?',
      )
      .run(JSON.stringify(key), id);
    database.pragma('wal_checkpoint(TRUNCATE)');
  };

  /**
   * Delete an identity
   */
  readonly delete = async (id: string): Promise<void> => {
    await this.initialize();
    const database = getSQLiteService().getDatabase();

    database.prepare('DELETE FROM vault_identities WHERE id = ?').run(id);
  };

  /**
   * Check if any identity exists that somebody can sign in with
   */
  readonly hasIdentity = async (): Promise<boolean> => {
    await this.initialize();
    return this.countWithKey() > 0;
  };

  private countWithKey(): number {
    const result = getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT COUNT(*) as count FROM vault_identities WHERE ${HAS_KEY}`,
      )
      .get() as { count: number };
    return result.count;
  }

  /**
   * Convert database row to IStoredIdentity
   */
  private rowToIdentity(row: StoredIdentityRow): IStoredIdentity {
    return {
      id: row.id,
      displayName: row.display_name,
      publicKey: row.public_key,
      encryptedPrivateKey: JSON.parse(
        row.encrypted_private_key,
      ) as IStoredIdentity['encryptedPrivateKey'],
      friendCode: row.friend_code,
      createdAt: row.created_at,
      avatar: row.avatar || undefined,
    };
  }
}

/**
 * Database row type
 */
interface StoredIdentityRow {
  id: string;
  display_name: string;
  public_key: string;
  encrypted_private_key: string;
  friend_code: string;
  created_at: string;
  avatar: string | null;
  is_active: number;
}

const identityRepositoryFactory: SingletonFactory<IdentityRepository> =
  createSingleton((): IdentityRepository => new IdentityRepository());

export function getIdentityRepository(): IdentityRepository {
  return identityRepositoryFactory.get();
}

export function resetIdentityRepository(): void {
  identityRepositoryFactory.reset();
}
