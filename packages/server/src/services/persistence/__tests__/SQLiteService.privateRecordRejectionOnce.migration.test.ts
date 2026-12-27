/** One rejection detail for each command. */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const CREATED_AT = '2026-09-02T19:00:00.000Z';
const UPDATED_AT = '2026-09-02T19:05:00.000Z';

const RECORD_INSERT = `
  INSERT INTO private_record (
    opaque_ref, campaign_session_id, command_id, record_kind, payload,
    payload_state, retention_class, created_at, updated_at
  ) VALUES (
    @opaqueRef, @campaignSessionId, @commandId, @recordKind, @payload,
    @payloadState, @retentionClass, @createdAt, @updatedAt
  )`;

const ERASE_SQL = `UPDATE private_record
  SET payload_state = 'erased', payload = NULL, updated_at = ?
  WHERE opaque_ref = ?`;

const REDACT_SQL = `UPDATE private_record
  SET payload_state = 'redacted', payload = ?, updated_at = ?
  WHERE opaque_ref = ?`;

function validPresent(overrides: Record<string, unknown> = {}) {
  return {
    opaqueRef: 'c'.repeat(32),
    campaignSessionId: 'session-1',
    commandId: 'cmd-1',
    recordKind: 'rejection-detail',
    payload: 'secret-body',
    payloadState: 'present',
    retentionClass: 'session',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function ownedSchema(db: Database.Database) {
  return db
    .prepare(
      `SELECT name, type, sql FROM sqlite_master
       WHERE tbl_name = 'private_record' AND sql IS NOT NULL
       ORDER BY type, name`,
    )
    .all();
}

describe('private record rejection-detail once SQLite migration', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'private-record-reject-once-'));
    dbPath = path.join(dir, 'private-record-reject.db');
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

  it('refuses two rejection-detail rows for one session and command as UNIQUE', () => {
    const db = database();
    db.prepare(RECORD_INSERT).run(validPresent());
    expect(() =>
      db
        .prepare(RECORD_INSERT)
        .run(validPresent({ opaqueRef: 'd'.repeat(32) })),
    ).toThrow(/UNIQUE/);
  });

  it.each([null, '   '])(
    'refuses a rejection-detail insert with command_id %j',
    (commandId) => {
      const db = database();
      expect(() =>
        db.prepare(RECORD_INSERT).run(validPresent({ commandId })),
      ).toThrow(/rejection-detail rows require a nonempty command_id/);
    },
  );

  it('allows gm-draft rows to omit command_id and to share one', () => {
    const db = database();
    for (const [ref, commandId] of [
      ['e', null],
      ['f', null],
      ['a', 'shared-cmd'],
      ['b', 'shared-cmd'],
    ] as const) {
      db.prepare(RECORD_INSERT).run(
        validPresent({
          opaqueRef: ref.repeat(32),
          recordKind: 'gm-draft',
          commandId,
        }),
      );
    }
    expect(
      db.prepare('SELECT COUNT(*) AS c FROM private_record').get(),
    ).toEqual({ c: 4 });
  });

  it('admits erase and redact UPDATEs on a rejection-detail row', () => {
    const db = database();
    const eraseRef = 'c'.repeat(32);
    const redactRef = 'd'.repeat(32);
    db.prepare(RECORD_INSERT).run(validPresent({ opaqueRef: eraseRef }));
    db.prepare(RECORD_INSERT).run(
      validPresent({ opaqueRef: redactRef, commandId: 'cmd-2' }),
    );
    db.prepare(ERASE_SQL).run(UPDATED_AT, eraseRef);
    db.prepare(REDACT_SQL).run('redacted-body', UPDATED_AT, redactRef);
    expect(
      db
        .prepare(
          `SELECT payload_state, payload FROM private_record WHERE opaque_ref = ?`,
        )
        .get(eraseRef),
    ).toEqual({ payload_state: 'erased', payload: null });
    expect(
      db
        .prepare(
          `SELECT payload_state, payload FROM private_record WHERE opaque_ref = ?`,
        )
        .get(redactRef),
    ).toEqual({ payload_state: 'redacted', payload: 'redacted-body' });
  });

  it('refuses an identity rewrite on a rejection-detail row', () => {
    const db = database();
    db.prepare(RECORD_INSERT).run(validPresent());
    expect(() =>
      db
        .prepare(
          `UPDATE private_record SET command_id = 'other' WHERE opaque_ref = ?`,
        )
        .run('c'.repeat(32)),
    ).toThrow(/identity pinned/);
  });

  it('re-applies v29 idempotently with index and trigger once', () => {
    const db = database();
    expect(
      db
        .prepare('SELECT version, name FROM migrations WHERE version = 29')
        .get(),
    ).toEqual({
      version: 29,
      name: 'private_record_rejection_detail_once',
    });
    db.prepare(RECORD_INSERT).run(validPresent());
    const schemaBefore = ownedSchema(db);

    resetSQLiteService();
    const raw = new Database(dbPath);
    raw.prepare('DELETE FROM migrations WHERE version >= 29').run();
    raw.close();

    const reopened = database();
    expect(ownedSchema(reopened)).toStrictEqual(schemaBefore);
    expect(
      reopened.prepare('SELECT COUNT(*) AS c FROM private_record').get(),
    ).toEqual({ c: 1 });
  });
});
