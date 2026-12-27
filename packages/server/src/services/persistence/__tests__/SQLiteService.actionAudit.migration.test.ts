import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);
const CREATED_AT = '2026-08-21T20:00:00.000Z';

const AUDIT_INSERT = `
  INSERT INTO action_audit (
    command_id, campaign_session_id, match_id, stream_type, stream_id,
    command_digest, actor_principal_id, actor_participant_id, actor_role,
    lifecycle_state, safe_reason_code, correlation_id, created_at, updated_at,
    published_receipt_id, committed_first_revision, committed_last_revision,
    committed_event_count
  ) VALUES (
    @commandId, @campaignSessionId, @matchId, @streamType, @streamId,
    @commandDigest, @actorPrincipalId, @actorParticipantId, @actorRole,
    @lifecycleState, @safeReasonCode, @correlationId, @createdAt, @updatedAt,
    @publishedReceiptId, @committedFirstRevision, @committedLastRevision,
    @committedEventCount
  )`;

const validAccepted = (overrides: Record<string, unknown> = {}) => ({
  commandId: 'cmd-accepted',
  campaignSessionId: 'session-1',
  matchId: 'match-1',
  streamType: 'campaign',
  streamId: 'campaign-alpha',
  commandDigest: DIGEST_A,
  actorPrincipalId: 'principal-1',
  actorParticipantId: 'participant-1',
  actorRole: 'player',
  lifecycleState: 'accepted',
  safeReasonCode: null,
  correlationId: 'corr-1',
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
  publishedReceiptId: null,
  committedFirstRevision: 1,
  committedLastRevision: 1,
  committedEventCount: 1,
  ...overrides,
});

const validRejected = (overrides: Record<string, unknown> = {}) =>
  validAccepted({
    commandId: 'cmd-rejected',
    lifecycleState: 'rejected',
    safeReasonCode: 'command-rejected',
    committedFirstRevision: null,
    committedLastRevision: null,
    committedEventCount: null,
    ...overrides,
  });

function plain<T extends object>(row: T): T {
  return Object.assign({}, row);
}

function ownedSchema(db: Database.Database) {
  return (
    db
      .prepare(
        `SELECT name, type, sql FROM sqlite_master
         WHERE tbl_name = 'action_audit' AND sql IS NOT NULL
         ORDER BY type, name`,
      )
      .all() as Array<{ name: string; type: string; sql: string }>
  ).map((row) => plain(row));
}

function nameCount(db: Database.Database, name: string): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS c FROM sqlite_master WHERE name = ?')
      .get(name) as { c: number }
  ).c;
}

describe('action audit SQLite migration', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'action-audit-migration-'));
    dbPath = path.join(dir, 'action-audit.db');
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

  it('crash-rerun after dropping the v11 record is clean', () => {
    const db = database();
    db.prepare(AUDIT_INSERT).run(validRejected());
    resetSQLiteService();
    const raw = new Database(dbPath);
    // The runner applies only what is above MAX(version): drop v11 and up.
    raw.prepare('DELETE FROM migrations WHERE version >= 11').run();
    raw.close();

    const reopened = database();
    expect(
      reopened
        .prepare('SELECT version, name FROM migrations WHERE version = 11')
        .get(),
    ).toEqual({ version: 11, name: 'action_audit_schema' });
    expect(
      reopened.prepare('SELECT COUNT(*) AS c FROM action_audit').get(),
    ).toEqual({ c: 1 });
  });

  it('re-applies v28 idempotently with index and trigger once', () => {
    const db = database();
    expect(
      plain(
        db
          .prepare('SELECT version, name FROM migrations WHERE version = 28')
          .get() as { version: number; name: string },
      ),
    ).toStrictEqual({
      version: 28,
      name: 'action_audit_session_command_identity',
    });
    db.prepare(AUDIT_INSERT).run(validAccepted());
    const schemaBefore = ownedSchema(db);

    resetSQLiteService();
    const raw = new Database(dbPath);
    raw.prepare('DELETE FROM migrations WHERE version >= 28').run();
    raw.close();

    const reopened = database();
    expect(ownedSchema(reopened)).toStrictEqual(schemaBefore);
    expect(nameCount(reopened, 'idx_action_audit_session_command')).toBe(1);
    expect(nameCount(reopened, 'action_audit_no_update')).toBe(1);
    expect(
      reopened.prepare('SELECT COUNT(*) AS c FROM action_audit').get(),
    ).toEqual({ c: 1 });
  });

  it.each([
    ['blank command_id', { commandId: '  ' }],
    ['short digest', { commandDigest: 'abc123' }],
    ['non-hex digest', { commandDigest: 'Z'.repeat(64) }],
    ['invalid role', { actorRole: 'admin' }],
    ['accepted without range', { committedFirstRevision: null }],
    [
      'rejected with range',
      {
        commandId: 'cmd-rejected',
        lifecycleState: 'rejected',
        safeReasonCode: 'command-rejected',
      },
    ],
    [
      'vetoed with wrong reason',
      {
        commandId: 'cmd-vetoed',
        lifecycleState: 'vetoed',
        safeReasonCode: 'command-rejected',
        committedFirstRevision: null,
        committedLastRevision: null,
        committedEventCount: null,
      },
    ],
  ])('rejects %s at the row level', (_label, overrides) => {
    const db = database();
    expect(() =>
      db.prepare(AUDIT_INSERT).run(validAccepted(overrides)),
    ).toThrow(/CHECK constraint failed/);
  });

  it('enforces unique command_id and refuses delete plus identity rewrite', () => {
    const db = database();
    db.prepare(AUDIT_INSERT).run(validAccepted());
    expect(() =>
      db
        .prepare(AUDIT_INSERT)
        .run(validAccepted({ campaignSessionId: 'session-2' })),
    ).toThrow(/UNIQUE/);
    expect(() =>
      db
        .prepare(`DELETE FROM action_audit WHERE command_id = 'cmd-accepted'`)
        .run(),
    ).toThrow(/append-once/);
    expect(() =>
      db
        .prepare(
          `UPDATE action_audit SET command_digest = ? WHERE command_id = 'cmd-accepted'`,
        )
        .run(DIGEST_B),
    ).toThrow(/append-once/);
  });

  it('allows the accepted published stamp once and refuses insert of published', () => {
    const db = database();
    db.prepare(AUDIT_INSERT).run(validAccepted());
    expect(() =>
      db.prepare(AUDIT_INSERT).run(
        validAccepted({
          commandId: 'cmd-published',
          lifecycleState: 'published',
          publishedReceiptId: 'receipt-1',
        }),
      ),
    ).toThrow(/one-time stamp/);
    db.prepare(
      `UPDATE action_audit
       SET lifecycle_state = 'published', published_receipt_id = 'receipt-1',
           updated_at = ?
       WHERE command_id = 'cmd-accepted'`,
    ).run('2026-08-21T20:05:00.000Z');
    expect(
      db
        .prepare(
          'SELECT lifecycle_state AS state, published_receipt_id AS receipt FROM action_audit',
        )
        .all(),
    ).toEqual([{ state: 'published', receipt: 'receipt-1' }]);
    expect(() =>
      db
        .prepare(
          `UPDATE action_audit SET published_receipt_id = 'receipt-2' WHERE command_id = 'cmd-accepted'`,
        )
        .run(),
    ).toThrow(/append-once/);
  });
});
