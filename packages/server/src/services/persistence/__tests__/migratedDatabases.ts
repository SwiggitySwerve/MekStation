/**
 * Fills a new, empty database from the first one this test file migrated.
 *
 * Running the whole migration catalog on an empty database takes about 35 ms of
 * CPU, and most persistence tests open a new database per case. The first empty
 * database of a test file still runs every migration through the product's own
 * runner; later ones start from a copy of that result.
 *
 * SQLiteService asks only for a database it found empty and is about to migrate
 * without a version cap, so half-migrated, older, newer and foreign files, and
 * every test that runs migrations itself, take the real path. An image is used
 * only while the catalog holds the same migrations it was made with.
 *
 * No file is read here: a read in the setup closure would make the result cache
 * (scripts/jest/cached-tests.js) key every test on the whole repository.
 *
 * Jest only: installed by jest.setup.js; dev and production builds never set it.
 */
import type Database from 'better-sqlite3';

import { writeFileSync } from 'node:fs';

import type {
  IMigratedDatabases,
  IMigration,
} from '@/services/persistence/SQLiteService';

type DatabaseClass = new (source: string | Buffer) => Database.Database;

interface IImage {
  readonly bytes: Buffer;
  readonly steps: readonly IMigration['up'][];
}

/** A `:memory:` image is not WAL, a file image is; neither opens as the other. */
const images = new Map<'memory' | 'file', IImage>();

/** Databases handed back to be migrated from empty; only these become an image. */
const migratingFromEmpty = new WeakSet<Database.Database>();

const kindOf = (db: Database.Database) => (db.memory ? 'memory' : 'file');

function isEmpty(db: Database.Database): boolean {
  return db.prepare('SELECT count(*) FROM sqlite_master').pluck().get() === 0;
}

/** The migrated database that replaces `db`, or null to migrate `db` itself. */
function open(
  db: Database.Database,
  migrations: readonly IMigration[],
): Database.Database | null {
  if (!isEmpty(db)) return null;
  const image = images.get(kindOf(db));
  if (
    !image ||
    image.steps.length !== migrations.length ||
    image.steps.some((up, index) => up !== migrations[index].up)
  ) {
    migratingFromEmpty.add(db);
    return null;
  }
  const Class = db.constructor as DatabaseClass;
  const { memory, name } = db;
  db.close();
  if (!memory) writeFileSync(name, image.bytes);
  const copy = new Class(memory ? image.bytes : name);
  copy.pragma('synchronous = OFF');
  if (!memory) copy.pragma('journal_mode = WAL');
  copy.pragma('foreign_keys = ON');
  return copy;
}

/** Remember `db` for this file's next database, if it was migrated from empty. */
function keep(db: Database.Database, migrations: readonly IMigration[]): void {
  if (!migratingFromEmpty.has(db)) return;
  images.set(kindOf(db), {
    bytes: db.serialize(),
    steps: migrations.map(({ up }) => up),
  });
}

export function installMigratedDatabases(): void {
  const migrated: IMigratedDatabases = { open, keep };
  Object.assign(globalThis, { __MEKSTATION_MIGRATED_DATABASES__: migrated });
}
