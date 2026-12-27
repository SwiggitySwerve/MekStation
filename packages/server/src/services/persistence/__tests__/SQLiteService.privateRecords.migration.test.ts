/** What a private record may hold, and that it is never deleted. */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const CREATED_AT = '2026-08-21T21:00:00.000Z';
const OPAQUE = 'c'.repeat(32);

const RECORD_INSERT = `
  INSERT INTO private_record (
    opaque_ref, campaign_session_id, command_id, record_kind, payload,
    payload_state, retention_class, created_at, updated_at
  ) VALUES (
    @opaqueRef, @campaignSessionId, @commandId, @recordKind, @payload,
    @payloadState, @retentionClass, @createdAt, @updatedAt
  )`;

function validPresent(overrides: Record<string, unknown> = {}) {
  return {
    opaqueRef: OPAQUE,
    campaignSessionId: 'session-1',
    commandId: 'cmd-1',
    recordKind: 'gm-reason',
    payload: 'secret-body',
    payloadState: 'present',
    retentionClass: 'session',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

describe('private records SQLite migration', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'private-records-migration-'));
    dbPath = path.join(dir, 'private-records.db');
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

  it('crash-rerun after dropping the v12 record is clean', () => {
    const db = database();
    db.prepare(RECORD_INSERT).run(validPresent());
    resetSQLiteService();
    const raw = new Database(dbPath);
    raw.prepare('DELETE FROM migrations WHERE version >= 12').run();
    raw.close();

    const reopened = database();
    expect(
      reopened
        .prepare('SELECT version, name FROM migrations WHERE version = 12')
        .get(),
    ).toEqual({ version: 12, name: 'private_records_schema' });
    expect(
      reopened.prepare('SELECT COUNT(*) AS c FROM private_record').get(),
    ).toEqual({ c: 1 });
    expect(
      reopened
        .prepare('SELECT COUNT(*) AS c FROM private_retention_state')
        .get(),
    ).toEqual({ c: 3 });
  });

  it.each([
    ['short opaque_ref', { opaqueRef: 'abcd' }],
    ['non-hex opaque_ref', { opaqueRef: 'G'.repeat(32) }],
    ['present with null payload', { payload: null }],
    ['erased with payload', { payloadState: 'erased', payload: 'x' }],
    ['redacted with null payload', { payloadState: 'redacted', payload: null }],
    ['invalid kind', { recordKind: 'notes' }],
    ['invalid retention class', { retentionClass: 'forever' }],
  ])('rejects %s at the row level', (_label, overrides) => {
    const db = database();
    expect(() =>
      db.prepare(RECORD_INSERT).run(validPresent(overrides)),
    ).toThrow(/CHECK constraint failed|payload_state present/);
  });

  it('refuses delete, allows present-to-erased, and refuses identity rewrite', () => {
    const db = database();
    db.prepare(RECORD_INSERT).run(validPresent());
    expect(() =>
      db.prepare(`DELETE FROM private_record WHERE opaque_ref = ?`).run(OPAQUE),
    ).toThrow(/may not be deleted/);
    db.prepare(
      `UPDATE private_record
       SET payload_state = 'erased', payload = NULL, updated_at = ?
       WHERE opaque_ref = ?`,
    ).run('2026-08-21T21:05:00.000Z', OPAQUE);
    expect(
      db
        .prepare(
          'SELECT payload_state, payload FROM private_record WHERE opaque_ref = ?',
        )
        .get(OPAQUE),
    ).toEqual({ payload_state: 'erased', payload: null });
    expect(() =>
      db
        .prepare(
          `UPDATE private_record SET record_kind = 'gm-draft' WHERE opaque_ref = ?`,
        )
        .run(OPAQUE),
    ).toThrow(/identity pinned/);
  });

  it('declares no foreign key and keeps the payload off the access audit', () => {
    const db = database();
    expect(db.prepare('PRAGMA foreign_key_list(private_record)').all()).toEqual(
      [],
    );
    const accessColumns = db
      .prepare('PRAGMA table_info(private_access_audit)')
      .all() as Array<{ name: string }>;
    expect(accessColumns.map((column) => column.name)).not.toContain('payload');
  });
});
