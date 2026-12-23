/**
 * Deterministic per-table inventory for the offline SQLite copy boundary.
 * Hashes must separate storage classes, keep 64-bit integers exact, cover
 * binary cells byte for byte, ignore physical row order, keep unknown
 * tables and count declared foreign-key edges and dangling references.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import { Buffer } from 'node:buffer';

import {
  compareSqliteInventories,
  inventorySqliteDatabase,
} from '@/services/persistence/cutover/sqlite';

function memoryDb(setup: string): Database.Database {
  const db = new Database(':memory:');
  db.exec(setup);
  return db;
}

function tableOf(db: Database.Database, name: string) {
  const table = inventorySqliteDatabase(db).inventory.tables.find(
    (entry) => entry.name === name,
  );
  if (!table) throw new Error(`missing table ${name}`);
  return table;
}

describe('inventorySqliteDatabase', () => {
  it('separates integer, real, text and blob cells with the same surface value', () => {
    const hashes = ['1', '1.0', "'1'", "X'31'"].map((literal) => {
      const db = memoryDb(
        `CREATE TABLE t (id INTEGER PRIMARY KEY, v);
         INSERT INTO t VALUES (1, ${literal});`,
      );
      try {
        return tableOf(db, 't').contentHash;
      } finally {
        db.close();
      }
    });
    expect(new Set(hashes).size).toBe(4);
  });

  it('keeps integers above 2^53 exact', () => {
    const big = (literal: string): string => {
      const db = memoryDb(
        `CREATE TABLE t (id INTEGER PRIMARY KEY, v INTEGER);
         INSERT INTO t VALUES (1, ${literal});`,
      );
      try {
        return tableOf(db, 't').contentHash;
      } finally {
        db.close();
      }
    };
    expect(big('9007199254740993')).not.toBe(big('9007199254740992'));
  });

  it('hashes every blob byte and ignores physical row order', () => {
    const build = (bytes: number[], reverse: boolean): string => {
      const db = memoryDb('CREATE TABLE blobs (id TEXT PRIMARY KEY, b BLOB)');
      try {
        const rows: Array<[string, Buffer]> = [
          ['a', Buffer.from(bytes)],
          ['b', Buffer.from([0, 255, 0])],
        ];
        const insert = db.prepare('INSERT INTO blobs VALUES (?, ?)');
        for (const row of reverse ? [...rows].reverse() : rows) {
          insert.run(...row);
        }
        return tableOf(db, 'blobs').contentHash;
      } finally {
        db.close();
      }
    };
    const all = Array.from({ length: 256 }, (_, index) => index);
    const flipped = [...all];
    flipped[200] = 201;
    expect(build(all, false)).toBe(build(all, true));
    expect(build(all, false)).not.toBe(build(flipped, false));
  });

  it('records counts and keys for unknown and keyless tables', () => {
    const db = memoryDb(
      `CREATE TABLE someone_elses_table (note TEXT);
       INSERT INTO someone_elses_table VALUES ('x'), ('x');
       CREATE TABLE keyed (a TEXT, b INTEGER, PRIMARY KEY (b, a)) WITHOUT ROWID;
       INSERT INTO keyed VALUES ('k', 2);`,
    );
    try {
      const { inventory, keys } = inventorySqliteDatabase(db);
      const unknown = inventory.tables.find(
        (t) => t.name === 'someone_elses_table',
      );
      expect(unknown).toMatchObject({ rowCount: 2, keyColumns: ['rowid'] });
      const keyed = inventory.tables.find((t) => t.name === 'keyed');
      expect(keyed).toMatchObject({ rowCount: 1, keyColumns: ['b', 'a'] });
      expect(keys.keyed).toEqual(['["i:2","s:k"]']);
      expect(inventory.integrity).toEqual(['ok']);
    } finally {
      db.close();
    }
  });

  it('counts declared edges and dangling references', () => {
    const db = memoryDb(
      `PRAGMA foreign_keys = OFF;
       CREATE TABLE parent (id TEXT PRIMARY KEY);
       CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES parent(id));
       INSERT INTO parent VALUES ('p1');
       INSERT INTO child VALUES ('c1', 'p1'), ('c2', 'gone'), ('c3', NULL);`,
    );
    try {
      const { inventory } = inventorySqliteDatabase(db);
      expect(inventory.edges).toEqual([
        expect.objectContaining({
          fromTable: 'child',
          toTable: 'parent',
          fromColumns: ['parent_id'],
          edgeCount: 2,
          danglingCount: 1,
        }),
      ]);
      expect(inventory.foreignKeyViolations).toBe(1);
    } finally {
      db.close();
    }
  });

  it('reports each difference between two inventories', () => {
    const a = memoryDb(
      `CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t VALUES (1, 'a');`,
    );
    const b = memoryDb(
      `CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t VALUES (1, 'b');
       CREATE TABLE extra (x);`,
    );
    try {
      const diff = compareSqliteInventories(
        inventorySqliteDatabase(a).inventory,
        inventorySqliteDatabase(b).inventory,
      );
      expect(diff).toEqual(
        expect.arrayContaining([
          'schemaHash differs',
          'table t: contentHash differs',
          'table extra: unexpected',
        ]),
      );
      expect(
        compareSqliteInventories(
          inventorySqliteDatabase(a).inventory,
          inventorySqliteDatabase(a).inventory,
        ),
      ).toEqual([]);
    } finally {
      a.close();
      b.close();
    }
  });

  it('skips FK edge row scans on empty tables and avoids duplicating declared PK columns in SELECT while keeping exact hashes', () => {
    const db = memoryDb(
      `CREATE TABLE parent (id TEXT PRIMARY KEY, label TEXT);
       CREATE TABLE composite_pk (a TEXT, b INTEGER, v TEXT, PRIMARY KEY (b, a));
       CREATE TABLE empty_child (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES parent(id));
       CREATE TABLE shadowed_rowid (rowid TEXT PRIMARY KEY, payload TEXT);
       INSERT INTO parent VALUES ('p2', 'two'), ('p1', 'one');
       INSERT INTO composite_pk VALUES ('k2', 2, 'v2'), ('k1', 1, 'v1');
       INSERT INTO shadowed_rowid VALUES ('r-1', 'first');`,
    );
    try {
      const preparedSql: string[] = [];
      const origPrepare = db.prepare.bind(db);
      const spyDb = Object.create(db) as Database.Database;
      spyDb.prepare = ((sql: string) => {
        preparedSql.push(sql);
        return origPrepare(sql);
      }) as typeof db.prepare;

      const { inventory, keys } = inventorySqliteDatabase(spyDb);

      // Empty FK table must still report its declared edge metadata without running a row SELECT.
      expect(inventory.edges).toEqual([
        expect.objectContaining({
          fromTable: 'empty_child',
          toTable: 'parent',
          fromColumns: ['parent_id'],
          edgeCount: 0,
          danglingCount: 0,
        }),
      ]);
      expect(
        preparedSql.some(
          (sql) =>
            sql.includes('FROM main."empty_child"') && sql.includes('WHERE'),
        ),
      ).toBe(false);

      // Declared PK columns must not be selected twice.
      expect(preparedSql).toContain('SELECT "id", "label" FROM main."parent"');
      expect(preparedSql).toContain(
        'SELECT "a", "b", "v" FROM main."composite_pk"',
      );
      expect(preparedSql).toContain(
        'SELECT "rowid", "payload" FROM main."shadowed_rowid"',
      );

      // Sorted key tuples and composite key order remain exact.
      expect(keys.parent).toEqual(['["s:p1"]', '["s:p2"]']);
      expect(keys.composite_pk).toEqual(['["i:1","s:k1"]', '["i:2","s:k2"]']);
      expect(keys.shadowed_rowid).toEqual(['["s:r-1"]']);
      expect(keys.empty_child).toEqual([]);
    } finally {
      db.close();
    }
  });
});
