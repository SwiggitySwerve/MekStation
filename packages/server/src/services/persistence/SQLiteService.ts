import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

import { createSingleton } from '@/services/core/createSingleton';
import { logger } from '@/utils/logger';

import { tableExists } from './sqliteSchema';
import { MIGRATIONS, type IMigration } from './SQLiteService.migrations';

export type { IMigration } from './SQLiteService.migrations';

/**
 * The database file was last written by a newer build than this one (S1b).
 * Opening it could settle or pay data this build cannot read, so it is refused
 * and left untouched.
 */
export class DatabaseNewerThanAppError extends Error {
  constructor(
    readonly fileVersion: number,
    readonly knownVersion: number,
  ) {
    super(
      `This data was saved by a newer version of MekStation (it records database version ${fileVersion}; this version knows up to ${knownVersion}). Update MekStation to open it. Nothing was changed.`,
    );
    this.name = 'DatabaseNewerThanAppError';
  }
}

/**
 * Why this build must not open a database that records `fileVersion`, or
 * null. `knownVersion` defaults to the head of this build's migration ladder.
 */
export function newerDatabaseError(
  fileVersion: number,
  knownVersion: number = Math.max(...MIGRATIONS.map((m) => m.version)),
): DatabaseNewerThanAppError | null {
  return fileVersion > knownVersion
    ? new DatabaseNewerThanAppError(fileVersion, knownVersion)
    : null;
}

export interface IDatabaseConfig {
  readonly path: string;
  readonly maxVersionHistory: number;
  /**
   * Stop the ladder at this version (inclusive). Production never
   * passes it. Contract tests need the real runner one step short of
   * head so a snapshot written there can be re-read after a later
   * initialize finishes the catalog.
   */
  readonly maxMigrationVersion?: number;
}

/**
 * Set only by jest.setup.js (packages/server/src/services/persistence/__tests__/migratedDatabases.ts), so a
 * test file runs the whole ladder once and copies the result for its other
 * empty databases. Never set in development or production builds.
 */
export interface IMigratedDatabases {
  open(
    db: Database.Database,
    migrations: readonly IMigration[],
  ): Database.Database | null;
  keep(db: Database.Database, migrations: readonly IMigration[]): void;
}
const migratedDatabases = () =>
  (
    globalThis as {
      __MEKSTATION_MIGRATED_DATABASES__?: IMigratedDatabases;
    }
  ).__MEKSTATION_MIGRATED_DATABASES__;

const DEFAULT_CONFIG: IDatabaseConfig = {
  path: process.env.DATABASE_PATH || './data/mekstation.db',
  maxVersionHistory: parseInt(process.env.MAX_VERSION_HISTORY || '50', 10),
};

export class SQLiteService {
  private db: Database.Database | null = null;
  private config: IDatabaseConfig;

  constructor(config: Partial<IDatabaseConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  initialize = (): void => {
    if (this.db) {
      return; // Already initialized
    }

    const dbDir = path.dirname(this.config.path);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    const db = new Database(this.config.path);
    this.db = db;

    try {
      db.pragma('journal_mode = WAL');
      db.pragma('foreign_keys = ON');

      this.runMigrations(db);
    } catch (error) {
      // Reset only the in-process handle. Never replace or remove the user's file.
      this.db = null;
      try {
        db.close();
      } catch (closeError) {
        logger.error(
          '[SQLiteService] Failed to close database after initialization failure:',
          closeError,
        );
      }
      throw error;
    }
  };

  getDatabase = (): Database.Database => {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.db;
  };

  isInitialized = (): boolean => {
    return this.db !== null;
  };

  close = (): void => {
    if (this.db) {
      this.db.pragma('wal_checkpoint(TRUNCATE)');
      this.db.close();
      this.db = null;
    }
  };

  getConfig = (): IDatabaseConfig => {
    return this.config;
  };

  private runMigrations(db: Database.Database): void {
    const currentVersion = this.getCurrentMigrationVersion(db);

    // Refused before the file is touched.
    const newer = newerDatabaseError(currentVersion);
    if (newer) throw newer;

    const cap = this.config.maxMigrationVersion;
    const images =
      currentVersion === 0 && cap === undefined
        ? migratedDatabases()
        : undefined;
    const migrated = images?.open(db, MIGRATIONS);
    if (migrated) {
      this.db = migrated;
      return;
    }
    for (const migration of MIGRATIONS) {
      if (migration.version <= currentVersion) {
        continue;
      }
      if (cap !== undefined && migration.version > cap) {
        continue;
      }
      this.runMigration(db, migration);
    }
    images?.keep(db, MIGRATIONS);
  }

  private getCurrentMigrationVersion(db: Database.Database): number {
    try {
      if (!tableExists(db, 'migrations')) {
        return 0;
      }

      const result = db
        .prepare(
          `
        SELECT MAX(version) as version FROM migrations
      `,
        )
        .get() as { version: number | null } | undefined;

      return result?.version ?? 0;
    } catch (error) {
      logger.error(
        '[SQLiteService] Failed to get current migration version:',
        error,
      );
      throw error;
    }
  }

  /**
   * A migration and its record commit together, since a schema change without
   * its record would run again at every start. Failures reach the caller.
   */
  private runMigration(db: Database.Database, migration: IMigration): void {
    logger.debug(`Running migration ${migration.version}: ${migration.name}`);

    const apply = db.transaction((): void => {
      if (typeof migration.up === 'string') {
        db.exec(migration.up);
      } else {
        migration.up(db);
      }

      // Never swallow a failure to record.
      db.prepare(
        `
          INSERT INTO migrations (version, name, applied_at)
          VALUES (?, ?, ?)
        `,
      ).run(migration.version, migration.name, new Date().toISOString());
    });

    apply();

    logger.debug(`Migration ${migration.version} complete`);
  }
}

let _sqliteConfig: Partial<IDatabaseConfig> | undefined;

// Closed when the process exits, so that a stopped app leaves one whole file
// and no write-ahead log beside it.
const sqliteServiceFactory = createSingleton(
  (): SQLiteService => {
    const service = new SQLiteService(_sqliteConfig);
    process.once('exit', service.close);
    return service;
  },
  (instance) => {
    process.off('exit', instance.close);
    instance.close();
  },
);

export function getSQLiteService(
  config?: Partial<IDatabaseConfig>,
): SQLiteService {
  if (config) {
    _sqliteConfig = config;
  }
  return sqliteServiceFactory.get();
}

export function resetSQLiteService(): void {
  sqliteServiceFactory.reset();
}

export { DEFAULT_CONFIG as DATABASE_CONFIG };
