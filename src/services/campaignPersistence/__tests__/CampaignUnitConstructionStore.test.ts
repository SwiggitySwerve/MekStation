/**
 * Immutable assigned-design store over an in-memory database migrated
 * through the real catalog. The store takes the caller's handle and must
 * never reach for the service singleton, so the service is mocked to
 * throw: any fallback to it fails every test.
 *
 * Pins: missing reads null; canonical and custom records round-trip the
 * exact JSON bytes; a repeat of the same record is a no-op; any changed
 * identity, version or byte is a conflict that leaves the row intact;
 * tampered rows throw on read and on write; invalid records write
 * nothing; delete is per campaign; no campaigns foreign key, so a
 * campaign save by INSERT OR REPLACE keeps the constructions.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import Database from 'better-sqlite3';

import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';

import {
  CampaignUnitConstructionError,
  deleteCampaignUnitConstructions,
  readCampaignUnitConstruction,
  writeCampaignUnitConstruction,
  type ICampaignUnitConstruction,
} from '../CampaignUnitConstructionStore';

jest.mock('@/services/persistence/SQLiteService', () => ({
  getSQLiteService: () => {
    throw new Error('the store must use the supplied handle');
  },
}));

const NOW = '2026-12-12T00:00:00.000Z';

function migratedDatabase(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  for (const migration of MIGRATIONS) {
    db.transaction((): void => {
      if (typeof migration.up === 'string') db.exec(migration.up);
      else migration.up(db);
      db.prepare(
        'INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(migration.version, migration.name, NOW);
    })();
  }
  return db;
}

// Whitespace, key order and a non-ASCII name are deliberate: the store
// must return these exact bytes, not a re-serialization.
const LOCUST_BYTES = '{ "name":"Locust LCT-1L",  "tonnage":20, "pilot":"Ré" }';
const CANONICAL: ICampaignUnitConstruction = {
  campaignId: 'campaign-a',
  unitId: 'roster-1',
  unitRef: 'locust-lct-1l',
  unitSource: 'canonical',
  data: LOCUST_BYTES,
};
const CUSTOM: ICampaignUnitConstruction = {
  campaignId: 'campaign-a',
  unitId: 'roster-2',
  unitRef: 'custom-locust-copy',
  unitSource: 'custom',
  sourceVersion: 3,
  data: '{"name":"Locust Copy","tonnage":20}',
};

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof CampaignUnitConstructionError) return error.code;
    throw error;
  }
  throw new Error('expected a CampaignUnitConstructionError');
}

function rowCount(db: Database.Database): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS n FROM campaign_unit_construction')
      .get() as { n: number }
  ).n;
}

/** Bypass the write-once trigger to simulate on-disk tampering. */
function tamper(db: Database.Database, assignment: string): void {
  db.exec('DROP TRIGGER campaign_unit_construction_no_update');
  db.prepare(
    `UPDATE campaign_unit_construction SET ${assignment}
      WHERE campaign_id = 'campaign-a' AND unit_id = 'roster-2'`,
  ).run();
}

describe('CampaignUnitConstructionStore', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = migratedDatabase();
  });

  afterEach(() => {
    db.close();
  });

  it('reads null for a roster unit with no recorded construction', () => {
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-1')).toBe(
      null,
    );
  });

  it('round-trips a canonical record byte for byte without a source version', () => {
    writeCampaignUnitConstruction(db, CANONICAL);
    const read = readCampaignUnitConstruction(db, 'campaign-a', 'roster-1');
    expect(read).toStrictEqual(CANONICAL);
    expect(read?.data).toBe(LOCUST_BYTES);
    expect(read !== null && 'sourceVersion' in read).toBe(false);
  });

  it('distinguishes a missing assigned copy from a legacy unit with no assignment', () => {
    writeCampaignUnitConstruction(db, CUSTOM);
    db.prepare(
      'DELETE FROM campaign_unit_construction WHERE campaign_id = ?',
    ).run(CUSTOM.campaignId);
    expect(
      codeOf(() =>
        readCampaignUnitConstruction(db, CUSTOM.campaignId, CUSTOM.unitId),
      ),
    ).toBe('corrupt');
    expect(codeOf(() => writeCampaignUnitConstruction(db, CUSTOM))).toBe(
      'corrupt',
    );
    expect(
      readCampaignUnitConstruction(db, CUSTOM.campaignId, 'legacy'),
    ).toBeNull();
    deleteCampaignUnitConstructions(db, CUSTOM.campaignId);
    expect(
      readCampaignUnitConstruction(db, CUSTOM.campaignId, CUSTOM.unitId),
    ).toBeNull();
  });

  it('round-trips a custom record with its pinned version', () => {
    writeCampaignUnitConstruction(db, CUSTOM);
    expect(
      readCampaignUnitConstruction(db, 'campaign-a', 'roster-2'),
    ).toStrictEqual(CUSTOM);
  });

  it('keeps two roster units of one design, and one unit id in two campaigns, apart', () => {
    const twin = { ...CANONICAL, unitId: 'roster-9', data: '{"twin":true}' };
    const other = { ...CANONICAL, campaignId: 'campaign-b', data: '{"b":1}' };
    writeCampaignUnitConstruction(db, CANONICAL);
    writeCampaignUnitConstruction(db, twin);
    writeCampaignUnitConstruction(db, other);
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-1')).toEqual(
      CANONICAL,
    );
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-9')).toEqual(
      twin,
    );
    expect(readCampaignUnitConstruction(db, 'campaign-b', 'roster-1')).toEqual(
      other,
    );
  });

  it('treats a repeat of the same record as a no-op', () => {
    writeCampaignUnitConstruction(db, CUSTOM);
    writeCampaignUnitConstruction(db, { ...CUSTOM });
    expect(rowCount(db)).toBe(1);
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-2')).toEqual(
      CUSTOM,
    );
  });

  it.each<[string, ICampaignUnitConstruction]>([
    ['one changed byte', { ...CUSTOM, data: CUSTOM.data.replace('20', '25') }],
    [
      're-serialized equal JSON',
      { ...CUSTOM, data: '{"tonnage":20,"name":"Locust Copy"}' },
    ],
    ['a different design ref', { ...CUSTOM, unitRef: 'custom-other' }],
    ['a different version', { ...CUSTOM, sourceVersion: 4 }],
    [
      'a different source',
      {
        campaignId: CUSTOM.campaignId,
        unitId: CUSTOM.unitId,
        unitRef: CUSTOM.unitRef,
        unitSource: 'canonical',
        data: CUSTOM.data,
      },
    ],
  ])('refuses %s for a recorded unit and keeps the original', (_, next) => {
    writeCampaignUnitConstruction(db, CUSTOM);
    expect(codeOf(() => writeCampaignUnitConstruction(db, next))).toBe(
      'conflict',
    );
    expect(rowCount(db)).toBe(1);
    expect(
      readCampaignUnitConstruction(db, 'campaign-a', 'roster-2'),
    ).toStrictEqual(CUSTOM);
  });

  it.each([
    ['the JSON bytes', `data = '{"name":"Locust Copy","tonnage":25}'`],
    ['the design ref', `unit_ref = 'custom-other'`],
    ['the source version', 'source_version = 4'],
    ['the digest', `digest = '${'0'.repeat(64)}'`],
  ])('throws when %s no longer match the recorded digest', (_, assignment) => {
    writeCampaignUnitConstruction(db, CUSTOM);
    tamper(db, assignment);
    expect(
      codeOf(() => readCampaignUnitConstruction(db, 'campaign-a', 'roster-2')),
    ).toBe('corrupt');
    // A corrupt row is neither an idempotent repeat nor a conflict.
    expect(codeOf(() => writeCampaignUnitConstruction(db, CUSTOM))).toBe(
      'corrupt',
    );
  });

  it.each<[string, Record<string, unknown>]>([
    ['a canonical record with a version', { ...CANONICAL, sourceVersion: 1 }],
    [
      'a custom record without a version',
      { ...CUSTOM, sourceVersion: undefined },
    ],
    ['a zero version', { ...CUSTOM, sourceVersion: 0 }],
    ['a negative version', { ...CUSTOM, sourceVersion: -1 }],
    ['a fractional version', { ...CUSTOM, sourceVersion: 1.5 }],
    ['an unsafe version', { ...CUSTOM, sourceVersion: 2 ** 53 }],
    ['a string version', { ...CUSTOM, sourceVersion: '3' }],
    ['an unknown source', { ...CANONICAL, unitSource: 'stock' }],
    ['an empty campaign id', { ...CANONICAL, campaignId: ' ' }],
    ['an empty unit id', { ...CANONICAL, unitId: '' }],
    ['an empty design ref', { ...CANONICAL, unitRef: '' }],
    ['data that is not JSON', { ...CANONICAL, data: '{"name":' }],
    ['data that is not an object', { ...CANONICAL, data: '[1,2]' }],
    ['null data', { ...CANONICAL, data: 'null' }],
    ['data with a lone surrogate', { ...CANONICAL, data: '{"n":"\ud800"}' }],
  ])('refuses %s and writes nothing', (_, record) => {
    expect(
      codeOf(() =>
        writeCampaignUnitConstruction(
          db,
          record as unknown as ICampaignUnitConstruction,
        ),
      ),
    ).toBe('invalid');
    expect(rowCount(db)).toBe(0);
  });

  it('deletes only the named campaign, after which a new record may be written', () => {
    const other = { ...CANONICAL, campaignId: 'campaign-b' };
    writeCampaignUnitConstruction(db, CANONICAL);
    writeCampaignUnitConstruction(db, CUSTOM);
    writeCampaignUnitConstruction(db, other);

    deleteCampaignUnitConstructions(db, 'campaign-a');

    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-1')).toBe(
      null,
    );
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-2')).toBe(
      null,
    );
    expect(readCampaignUnitConstruction(db, 'campaign-b', 'roster-1')).toEqual(
      other,
    );
    const replacement = { ...CUSTOM, sourceVersion: 4 };
    writeCampaignUnitConstruction(db, replacement);
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-2')).toEqual(
      replacement,
    );
  });

  it('needs no campaigns row and survives a campaign save by INSERT OR REPLACE', () => {
    writeCampaignUnitConstruction(db, CANONICAL);
    const save = db.prepare(
      `INSERT OR REPLACE INTO campaigns
         (id, version, schema_version, name, faction_id, campaign_date,
          balance, saved_at, origin_device_id, payload)
       VALUES ('campaign-a', ?, 1, 'A', 'f', '3025-01-01', 0, ?, 'd', '{}')`,
    );
    save.run(1, NOW);
    save.run(2, NOW);
    expect(readCampaignUnitConstruction(db, 'campaign-a', 'roster-1')).toEqual(
      CANONICAL,
    );
  });
});
