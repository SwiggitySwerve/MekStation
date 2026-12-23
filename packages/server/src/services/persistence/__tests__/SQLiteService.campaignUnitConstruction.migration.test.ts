/**
 * Campaign unit construction schema through the real migration runner:
 * registration at version 36, fresh create, upgrade from version 35
 * without touching existing rows, idempotent re-apply, row-level CHECKs
 * (identity, source/version coupling, digest shape, non-empty JSON) and
 * the write-once trigger. No foreign key into campaigns: the campaign
 * writer saves by INSERT OR REPLACE, which would cascade a delete.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';

// Looked up by name, not imported, so RED fails on behaviour rather than
// on a missing module.
const MIGRATION = MIGRATIONS.find(
  (migration) => migration.name === 'campaign_unit_construction_schema',
);
const VERSION = MIGRATION?.version ?? 36;
const NOW = '2026-12-12T00:00:00.000Z';
const DIGEST = 'a'.repeat(64);

const INSERT = `INSERT INTO campaign_unit_construction
  (campaign_id, unit_id, unit_ref, unit_source, source_version, data, digest)
  VALUES (@campaignId, @unitId, @unitRef, @unitSource, @sourceVersion, @data, @digest)`;

const row = (overrides: Record<string, unknown> = {}) => ({
  campaignId: 'campaign-a',
  unitId: 'roster-1',
  unitRef: 'locust-lct-1l',
  unitSource: 'canonical',
  sourceVersion: null,
  data: '{"name":"Locust"}',
  digest: DIGEST,
  ...overrides,
});

function apply(db: Database.Database, below: number): void {
  for (const migration of MIGRATIONS) {
    if (migration.version >= below) continue;
    db.transaction((): void => {
      if (typeof migration.up === 'string') db.exec(migration.up);
      else migration.up(db);
      db.prepare(
        'INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(migration.version, migration.name, NOW);
    })();
  }
}

function hasTable(db: Database.Database): boolean {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'campaign_unit_construction'",
      )
      .get() !== undefined
  );
}

describe('SQLiteService campaign unit construction migration', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'sqlite-unit-construction-'));
    dbPath = path.join(dir, 'test.db');
    resetSQLiteService();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function database(): Database.Database {
    getSQLiteService({ path: dbPath }).initialize();
    return getSQLiteService().getDatabase();
  }

  it('is registered in the catalog at version 36', () => {
    // The head pin lives in the replayCheckpointsBranch R6 test.
    expect(MIGRATION?.version).toBe(36);
  });

  it('creates the table on a fresh database keyed by campaign and roster unit', () => {
    const db = database();
    const columns = (
      db.pragma('table_info(campaign_unit_construction)') as Array<{
        name: string;
        pk: number;
      }>
    ).map((column) => [column.name, column.pk]);
    expect(columns).toEqual([
      ['campaign_id', 1],
      ['unit_id', 2],
      ['unit_ref', 0],
      ['unit_source', 0],
      ['source_version', 0],
      ['data', 0],
      ['digest', 0],
    ]);
    expect(db.pragma('foreign_key_list(campaign_unit_construction)')).toEqual(
      [],
    );
  });

  it('upgrades a version-35 database without touching its rows, and re-applies idempotently', () => {
    const raw = new Database(dbPath);
    try {
      apply(raw, VERSION);
      raw
        .prepare(
          `INSERT INTO campaigns (id, version, schema_version, name, faction_id,
           campaign_date, balance, saved_at, origin_device_id, payload)
         VALUES ('campaign-a', 1, 1, 'A', 'f', '3025-01-01', 0, ?, 'd', '{}')`,
        )
        .run(NOW);
      expect(hasTable(raw)).toBe(false);
    } finally {
      raw.close();
    }

    const db = database();
    expect(hasTable(db)).toBe(true);
    expect(db.prepare('SELECT id, payload FROM campaigns').all()).toEqual([
      { id: 'campaign-a', payload: '{}' },
    ]);
    db.prepare(INSERT).run(row());
    if (typeof MIGRATION?.up === 'string') db.exec(MIGRATION.up);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM campaign_unit_construction').get(),
    ).toEqual({ n: 1 });
  });

  it('accepts a canonical row without a version and a custom row with one', () => {
    const db = database();
    db.prepare(INSERT).run(row());
    db.prepare(INSERT).run(
      row({ unitId: 'roster-2', unitSource: 'custom', sourceVersion: 3 }),
    );
    expect(() => db.prepare(INSERT).run(row())).toThrow(
      /UNIQUE constraint failed|PRIMARY KEY/,
    );
  });

  it.each<[string, Record<string, unknown>]>([
    ['an empty campaign id', { campaignId: ' ' }],
    ['an empty unit id', { unitId: '' }],
    ['an empty design ref', { unitRef: '' }],
    ['an unknown source', { unitSource: 'stock' }],
    ['a canonical version', { sourceVersion: 1 }],
    ['a custom row without a version', { unitSource: 'custom' }],
    ['a zero custom version', { unitSource: 'custom', sourceVersion: 0 }],
    ['a text custom version', { unitSource: 'custom', sourceVersion: 'three' }],
    ['a real custom version', { unitSource: 'custom', sourceVersion: 1.5 }],
    ['empty data', { data: '' }],
    ['a short digest', { digest: 'a'.repeat(63) }],
    ['an upper-case digest', { digest: 'A'.repeat(64) }],
  ])('refuses %s', (_, overrides) => {
    const db = database();
    expect(() => db.prepare(INSERT).run(row(overrides))).toThrow(
      /CHECK constraint failed/,
    );
  });

  it('refuses every UPDATE; rows are write-once', () => {
    const db = database();
    db.prepare(INSERT).run(row());
    expect(() =>
      db.prepare("UPDATE campaign_unit_construction SET data = '{}'").run(),
    ).toThrow(/write-once/);
    db.prepare('DELETE FROM campaign_unit_construction').run();
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM campaign_unit_construction').get(),
    ).toEqual({ n: 0 });
  });
});
