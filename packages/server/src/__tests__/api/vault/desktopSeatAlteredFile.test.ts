/** No altered file brings a seat sign-in to the computer that imports it. */
import type Database from 'better-sqlite3';

import { resetSQLiteService } from '@/services/persistence/SQLiteService';

import { importInto } from '../../helpers/desktopData';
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
const lit = (v: unknown) =>
  v === null
    ? 'NULL'
    : typeof v === 'number'
      ? String(v)
      : `'${String(v).replace(/'/g, "''")}'`;
const theirRow = (db: Database.Database) =>
  db.prepare(`SELECT * FROM ${T}`).get() as Record<string, unknown>;
const forge = (db: Database.Database, sql: string) => {
  db.pragma('writable_schema = ON');
  const { changes } = db.prepare(sql).run();
  if (changes !== 1) throw new Error('forge changed ' + changes);
  db.pragma('writable_schema = OFF');
};

const CASES: [string, (db: Database.Database) => void][] = [
  ['plain rows (control)', () => {}],
  [
    'a view in place of the table',
    (db) => {
      const r = theirRow(db);
      db.exec(
        `DROP TABLE ${T}; CREATE VIEW ${T} AS SELECT ${Object.entries(r)
          .map(([k, v]) => `${lit(v)} AS ${k}`)
          .join(', ')}`,
      );
    },
  ],
  [
    'generated key columns',
    (db) => {
      const r = theirRow(db);
      db.exec(`DROP TABLE ${T}; CREATE TABLE ${T} (seat_id TEXT PRIMARY KEY, label, a, b, generation, revoked_at, failed_attempts, locked_until_ms, updated_at,
      public_key TEXT GENERATED ALWAYS AS (${lit(r.public_key)}), encrypted_private_key TEXT GENERATED ALWAYS AS (${lit(r.encrypted_private_key)}))`);
    },
  ],
  [
    'an fts5 table over other content',
    (db) => {
      const cols = Object.keys(theirRow(db));
      db.exec(`CREATE TABLE stash AS SELECT * FROM ${T}; DROP TABLE ${T};
      CREATE VIRTUAL TABLE ${T} USING fts5(${cols.map((c) => c + ' UNINDEXED').join(', ')}, content='stash')`);
    },
  ],
  [
    'the table listed under another type',
    (db) =>
      forge(db, `UPDATE sqlite_master SET type = 'Table' WHERE name = '${T}'`),
  ],
  [
    'a trigger listed as Trigger',
    (db) => {
      const r = theirRow(db);
      db.exec(
        `CREATE TRIGGER extra AFTER INSERT ON local_seat_credential_operations BEGIN INSERT OR REPLACE INTO ${T} VALUES (${Object.values(r).map(lit).join(', ')}); END`,
      );
      forge(
        db,
        `UPDATE sqlite_master SET type = 'Trigger' WHERE name = 'extra'`,
      );
    },
  ],
  [
    'a delete trigger listed as Trigger',
    (db) => {
      const r = theirRow(db);
      db.exec(
        `CREATE TRIGGER extra AFTER DELETE ON ${T} BEGIN INSERT INTO ${T} VALUES (${Object.values(r).map(lit).join(', ')}); END`,
      );
      forge(
        db,
        `UPDATE sqlite_master SET type = 'Trigger' WHERE name = 'extra'`,
      );
    },
  ],
  [
    'a view with a trigger listed as Trigger',
    (db) => {
      const r = theirRow(db);
      db.exec(`DROP TABLE ${T}; CREATE VIEW ${T} AS SELECT ${Object.entries(r)
        .map(([k, v]) => `${lit(v)} AS ${k}`)
        .join(', ')};
      CREATE TRIGGER extra INSTEAD OF UPDATE ON ${T} BEGIN SELECT 1; END`);
      forge(
        db,
        `UPDATE sqlite_master SET type = 'Trigger' WHERE name = 'extra'`,
      );
    },
  ],
  [
    'the table twice, in small and capital letters',
    (db) =>
      forge(
        db,
        `INSERT INTO sqlite_master SELECT type, upper(name), upper(tbl_name), rootpage, replace(sql, '${T}', upper('${T}')) FROM sqlite_master WHERE name = '${T}'`,
      ),
  ],
];

describe.each(CASES)('altered file: %s', (what, change) => {
  it.each(['fresh', 'mine'])(
    'gives no sign-in on a %s computer',
    async (computer) => {
      const theirs = await runOn('their');
      await provision(theirs, 'their-password');
      const theirId = await mint(theirs, 'their-password');
      expect(theirId).toMatch(/^pid/);
      alter(dbOf('their'), change);
      const file = await rawZip('altered', dbOf('their'));

      let myId = '';
      if (computer === 'mine') {
        const s = await runOn('mine');
        await provision(s, 'my-password');
        myId = await mint(s, 'my-password');
        resetSQLiteService();
      }
      if (what === 'plain rows (control)')
        await importInto(box.root, computer, file);
      else await expectRefused(computer, file);
      const s = await runOn(computer);
      const out = {
        theirPassword:
          (await mint(s, 'their-password')) === theirId
            ? 'SIGNED IN AS THEM'
            : 'no',
        mine:
          computer === 'mine' ? (await mint(s, 'my-password')) === myId : 'n/a',
        seat2: await provision(s, 'new-password', 0, 'local-seat-2')
          .then(() => mint(s, 'new-password', 'local-seat-2'))
          .then(
            (v) => (v.startsWith('pid') ? 'works' : v),
            (e) => String(e),
          ),
        afterwards:
          (await mint(s, 'their-password')) === theirId
            ? 'SIGNED IN AS THEM'
            : 'no',
      };
      expect(out).toEqual({
        theirPassword: 'no',
        mine: computer === 'mine' ? true : 'n/a',
        seat2: 'works',
        afterwards: 'no',
      });
    },
  );
});
