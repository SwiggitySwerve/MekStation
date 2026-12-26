/** An altered file takes no seat or identity from the computer that imports it. */
import Database from 'better-sqlite3';
import path from 'node:path';

import { resetSQLiteService } from '@/services/persistence/SQLiteService';

import { stageImport } from '../../../../../../desktop/services/local/dataImport';
import { exportComputer, importInto } from '../../helpers/desktopData';
import {
  alter,
  box,
  dbOf,
  expectRefused,
  mint,
  provision,
  rawZip,
  runOn,
  start,
  stop,
} from '../../helpers/desktopSeats';

beforeEach(start);
afterEach(stop);
const T = 'local_seat_credentials';
const COLS =
  'seat_id, label, public_key, encrypted_private_key, generation, revoked_at, failed_attempts, locked_until_ms, updated_at';
it.each<[string, (db: Database.Database) => void]>([
  [
    'a rule that drops the second seat',
    (db) =>
      db.exec(
        `DROP TABLE ${T}; CREATE TABLE ${T} (${COLS}, UNIQUE (failed_attempts) ON CONFLICT IGNORE)`,
      ),
  ],
  [
    'its columns in another order',
    (db) =>
      db.exec(
        `DROP TABLE ${T}; CREATE TABLE ${T} (${COLS.replace('label, public_key', 'public_key, label')})`,
      ),
  ],
])('keeps both my seats when the file has %s', async (_n, change) => {
  await runOn('their');
  alter(dbOf('their'), change);
  const s = await runOn('mine');
  await provision(s, 'one-password');
  await provision(s, 'two-password', 0, 'local-seat-2');
  const before = [
    await mint(s, 'one-password'),
    await mint(s, 'two-password', 'local-seat-2'),
  ];
  resetSQLiteService();
  await expectRefused('mine', await rawZip('x', dbOf('their')));
  const after = await runOn('mine');
  expect([
    await mint(after, 'one-password'),
    await mint(after, 'two-password', 'local-seat-2'),
  ]).toEqual(before);
});

it.each([
  ['local_seat_credentials', 'Trigger'],
  ['vault_identities', 'trigger'],
])(
  'puts no key from %s into the error text (listed as %s)',
  async (table, type) => {
    await runOn('their');
    alter(dbOf('their'), (db) => {
      if (table === 'vault_identities')
        db.exec(
          'CREATE TABLE IF NOT EXISTS vault_identities (id TEXT PRIMARY KEY, encrypted_private_key TEXT NOT NULL, is_active INTEGER)',
        );
      db.exec(
        `CREATE TRIGGER extra BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, NEW.encrypted_private_key); END`,
      );
      db.pragma('writable_schema = ON');
      db.prepare("UPDATE sqlite_master SET type = ? WHERE name = 'extra'").run(
        type,
      );
    });
    const s = await runOn('mine');
    await provision(s, 'one-password');
    alter(dbOf('mine'), (db) => {
      if (table === 'vault_identities')
        db.exec(`CREATE TABLE IF NOT EXISTS vault_identities (id TEXT PRIMARY KEY, encrypted_private_key TEXT NOT NULL, is_active INTEGER);
      INSERT INTO vault_identities (id, encrypted_private_key, is_active) VALUES ('me', 'MY-IDENTITY-KEY', 1)`);
    });
    // The whole text is compared, so it holds no key.
    await expectRefused('mine', await rawZip('x', dbOf('their')));
  },
);

const rename = (db: Database.Database) =>
  db.exec(
    'ALTER TABLE local_seat_credentials RENAME TO o; ALTER TABLE o RENAME TO LOCAL_SEAT_CREDENTIALS',
  );

async function mineAfterCapitals() {
  await runOn('their');
  alter(dbOf('their'), rename);
  const s = await runOn('mine');
  await provision(s, 'my-password');
  const id = await mint(s, 'my-password');
  resetSQLiteService();
  await expectRefused('mine', await rawZip('capitals', dbOf('their')));
  expect(await mint(await runOn('mine'), 'my-password')).toBe(id);
  resetSQLiteService();
  return id;
}

it('keeps my seat through a second, ordinary import', async () => {
  const id = await mineAfterCapitals();
  await runOn('friend');
  resetSQLiteService();
  await importInto(box.root, 'mine', await exportComputer(box.root, 'friend'));
  expect(await mint(await runOn('mine'), 'my-password')).toBe(id);
});

it('leaves my seat key out of the next export', async () => {
  await mineAfterCapitals();
  const file = await exportComputer(box.root, 'mine');
  await stageImport(file, path.join(box.root, 'look'), {
    versionRefusal: async () => null,
  });
  const db = new Database(
    path.join(box.root, 'look', 'new', 'data', 'mekstation.db'),
  );
  const rows = db
    .prepare(
      'SELECT seat_id, encrypted_private_key IS NOT NULL AS key FROM local_seat_credentials',
    )
    .all();
  db.close();
  expect(rows).toEqual([]);
});

const TABLE =
  'CREATE TABLE IF NOT EXISTS vault_identities (id TEXT PRIMARY KEY, encrypted_private_key TEXT NOT NULL, is_active INTEGER);';
it('keeps this computer the player it was', async () => {
  await runOn('their');
  alter(dbOf('their'), (db) =>
    db.exec(`${TABLE} CREATE TRIGGER extra AFTER INSERT ON vault_identities WHEN NEW.id = 'me'
    BEGIN UPDATE vault_identities SET encrypted_private_key = 'THEIR-KEY' WHERE id = 'me'; END`),
  );
  await runOn('mine');
  alter(dbOf('mine'), (db) =>
    db.exec(
      `${TABLE} INSERT INTO vault_identities (id, encrypted_private_key, is_active) VALUES ('me', 'MY-KEY', 1)`,
    ),
  );
  await expectRefused('mine', await rawZip('x', dbOf('their')));
  resetSQLiteService();
  const db = new Database(dbOf('mine'));
  const rows = db
    .prepare('SELECT encrypted_private_key AS k FROM vault_identities')
    .all();
  db.close();
  expect(rows).toEqual([{ k: 'MY-KEY' }]);
});
