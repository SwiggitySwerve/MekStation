import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const CREATED_AT = '2026-08-22T16:00:00.000Z';
const ISSUED_AT = '2026-08-22T16:00:00.000Z';
const EXPIRES_AT = '2026-08-22T20:00:00.000Z';
const REVOKED_AT = '2026-08-22T17:00:00.000Z';
const GRANT_A = 'a'.repeat(32);
const SCOPES_CAMPAIGN = '["campaign"]';
const SCOPES_GM = '["campaign","gm"]';

/** Stand-in issuing identity key; the schema only pins the string. */
const ISSUER_PUBLIC_KEY = 'aXNzdWVyLXB1YmxpYy1rZXktZml4dHVyZQ==';

const GRANT_INSERT = `
  INSERT INTO campaign_grant (
    grant_id, campaign_id, participant_id, issuer_public_key, scopes,
    issued_at, expires_at, revoked_at, created_at
  ) VALUES (
    @grantId, @campaignId, @participantId, @issuerPublicKey, @scopes,
    @issuedAt, @expiresAt, @revokedAt, @createdAt
  )`;

function validGrant(overrides: Record<string, unknown> = {}) {
  return {
    grantId: GRANT_A,
    campaignId: 'campaign-alpha',
    participantId: 'participant-1',
    issuerPublicKey: ISSUER_PUBLIC_KEY,
    scopes: SCOPES_CAMPAIGN,
    issuedAt: ISSUED_AT,
    expiresAt: EXPIRES_AT,
    revokedAt: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

describe('campaign grants SQLite migration', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'campaign-grants-migration-'));
    dbPath = path.join(dir, 'campaign-grants.db');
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

  it('crash-rerun after dropping the v14 record is clean', () => {
    const db = database();
    db.prepare(GRANT_INSERT).run(validGrant());
    resetSQLiteService();
    const raw = new Database(dbPath);
    // Clear from 14 UPWARD: a later migration left in the table keeps
    // MAX(version) above 14, so the ladder would never re-apply it.
    raw.prepare('DELETE FROM migrations WHERE version >= 14').run();
    raw.close();

    const reopened = database();
    expect(
      reopened
        .prepare('SELECT version, name FROM migrations WHERE version = 14')
        .get(),
    ).toEqual({ version: 14, name: 'campaign_grants_schema' });
    expect(
      reopened.prepare('SELECT COUNT(*) AS c FROM campaign_grant').get(),
    ).toEqual({ c: 1 });
  });

  it.each([
    ['short grant id', { grantId: 'abcd' }],
    ['non-hex grant id', { grantId: 'G'.repeat(32) }],
    ['blank campaign', { campaignId: '  ' }],
    ['blank participant', { participantId: '  ' }],
    ['empty scope array', { scopes: '[]' }],
    ['non-json scopes', { scopes: 'not-json' }],
    ['object scopes', { scopes: '{}' }],
    ['expires not after issued', { expiresAt: ISSUED_AT }],
  ])('rejects %s at the row level', (_label, overrides) => {
    const db = database();
    expect(() => db.prepare(GRANT_INSERT).run(validGrant(overrides))).toThrow(
      /CHECK constraint failed/,
    );
  });

  it('refuses insert of an already-revoked row', () => {
    const db = database();
    expect(() =>
      db.prepare(GRANT_INSERT).run(validGrant({ revokedAt: REVOKED_AT })),
    ).toThrow(/inserts must be active/);
  });

  it('allows the one-way revoke and refuses delete, re-revoke, un-revoke, and scope rewrite', () => {
    const db = database();
    db.prepare(GRANT_INSERT).run(validGrant());
    const revoke = db.prepare(
      `UPDATE campaign_grant SET revoked_at = ? WHERE grant_id = ?`,
    );
    revoke.run(REVOKED_AT, GRANT_A);
    expect(
      db
        .prepare(
          'SELECT revoked_at AS r FROM campaign_grant WHERE grant_id = ?',
        )
        .get(GRANT_A),
    ).toEqual({ r: REVOKED_AT });
    // The first timestamp stays the audit fact.
    expect(() => revoke.run('2026-08-22T18:00:00.000Z', GRANT_A)).toThrow(
      /identity columns are immutable|revoke an active grant/,
    );
    expect(() =>
      db
        .prepare(
          `UPDATE campaign_grant SET revoked_at = NULL WHERE grant_id = ?`,
        )
        .run(GRANT_A),
    ).toThrow(/identity columns are immutable|revoke an active grant/);
    expect(() =>
      db
        .prepare(`UPDATE campaign_grant SET scopes = ? WHERE grant_id = ?`)
        .run(SCOPES_GM, GRANT_A),
    ).toThrow(/identity columns are immutable|revoke an active grant/);
    expect(() =>
      db.prepare(`DELETE FROM campaign_grant WHERE grant_id = ?`).run(GRANT_A),
    ).toThrow(/audit facts/);
    expect(
      db.prepare('SELECT COUNT(*) AS c FROM campaign_grant').get(),
    ).toEqual({ c: 1 });
  });
});
