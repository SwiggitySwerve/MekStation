/**
 * A database copied from the file's first migrated one must be what the whole
 * migration ladder would have built.
 */
import type Database from 'better-sqlite3';

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SQLiteService } from '@/services/persistence/SQLiteService';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';

const HOOK = '__MEKSTATION_MIGRATED_DATABASES__';
const hooks = globalThis as Record<string, unknown>;
const installed = hooks[HOOK];

let dir: string;
let next = 0;
const opened: SQLiteService[] = [];

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'migrated-databases-'));
});
afterEach(() => {
  hooks[HOOK] = installed;
  for (const service of opened.splice(0)) service.close();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function migrate(memory: boolean, maxMigrationVersion?: number) {
  const file = memory ? ':memory:' : path.join(dir, `${(next += 1)}.db`);
  const service = new SQLiteService({ path: file, maxMigrationVersion });
  opened.push(service);
  service.initialize();
  return service.getDatabase();
}

/** Schema text, every table's rows (record times aside) and connection state. */
function contentsOf(db: Database.Database) {
  const schema = db
    .prepare('SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY 1,2')
    .all() as { type: string; name: string }[];
  const rows = Object.fromEntries(
    schema
      .filter(({ type }) => type === 'table')
      .map(({ name }) => [
        name,
        db
          .prepare(`SELECT * FROM "${name}"`)
          .all()
          .map((row) => ({ ...(row as object), applied_at: undefined })),
      ]),
  );
  return {
    schema,
    rows,
    foreignKeys: db.pragma('foreign_keys', { simple: true }),
    journalMode: db.pragma('journal_mode', { simple: true }),
    integrity: db.pragma('integrity_check', { simple: true }),
  };
}

const stepsRun = (run: () => Database.Database) => {
  const steps = MIGRATIONS.filter(
    (step): step is typeof step & { up: (db: Database.Database) => void } =>
      typeof step.up === 'function',
  );
  const spies = steps.map((step) => jest.spyOn(step, 'up'));
  try {
    run();
    return spies.filter((spy) => spy.mock.calls.length > 0).length;
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
};

it.each([
  ['in-memory', true],
  ['file', false],
])('copies the %s database the whole ladder builds', (_, memory) => {
  hooks[HOOK] = undefined;
  const real = contentsOf(migrate(memory));
  expect(real.schema.length).toBeGreaterThan(50);

  hooks[HOOK] = installed;
  migrate(memory).exec('CREATE TABLE left_by_a_test(x); PRAGMA user_version=7');
  const open = jest.spyOn(installed as { open: () => unknown }, 'open');
  const copy = migrate(memory);
  expect(open.mock.results[0]?.value).toBe(copy);
  open.mockRestore();
  expect(contentsOf(copy)).toEqual(real);
});

it('runs the real ladder for a capped database and for a changed catalog', () => {
  migrate(true);
  expect(
    migrate(true, 5)
      .prepare('SELECT max(version) FROM migrations')
      .pluck()
      .get(),
  ).toBe(5);
  // Spying replaces each step's function: the image no longer matches.
  expect(stepsRun(() => migrate(true))).toBeGreaterThan(0);
});

it('leaves a database that already holds a table to the real ladder', () => {
  migrate(false);
  const file = path.join(dir, 'foreign.db');
  const Class = migrate(false).constructor as new (
    file: string,
  ) => Database.Database;
  const foreign = new Class(file);
  foreign.exec('CREATE TABLE kept(x); INSERT INTO kept VALUES (1)');
  foreign.close();
  const service = new SQLiteService({ path: file });
  opened.push(service);
  service.initialize();
  const db = service.getDatabase();
  expect(db.prepare('SELECT x FROM kept').pluck().get()).toBe(1);
  expect(db.prepare('SELECT max(version) FROM migrations').pluck().get()).toBe(
    MIGRATIONS.length,
  );
});
