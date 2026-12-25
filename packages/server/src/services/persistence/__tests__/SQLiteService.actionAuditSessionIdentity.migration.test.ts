/**
 * v28 action-audit session identity. PK stays command_id; the named
 * pair index and action_audit_no_update are additive. The admitted
 * stamp is the same accepted-to-published transition as v11.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const DIGEST_A = 'a'.repeat(64);
const CREATED_AT = '2026-09-02T18:00:00.000Z';
const STAMPED_AT = '2026-09-02T18:05:00.000Z';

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

const PUBLISH_SQL = `UPDATE action_audit
  SET lifecycle_state = 'published', published_receipt_id = ?, updated_at = ?
  WHERE command_id = ?`;

function validAccepted(overrides: Record<string, unknown> = {}) {
  return {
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
  };
}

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

describe('action audit session identity SQLite migration', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'action-audit-session-id-'));
    dbPath = path.join(dir, 'action-audit-session.db');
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

  it('admits the accepted-to-published stamp through PUBLISH_SQL', () => {
    const db = database();
    db.prepare(AUDIT_INSERT).run(validAccepted());
    db.prepare(PUBLISH_SQL).run('receipt-1', STAMPED_AT, 'cmd-accepted');
    expect(
      plain(
        db
          .prepare(
            `SELECT lifecycle_state, published_receipt_id FROM action_audit
             WHERE command_id = 'cmd-accepted'`,
          )
          .get() as { lifecycle_state: string; published_receipt_id: string },
      ),
    ).toStrictEqual({
      lifecycle_state: 'published',
      published_receipt_id: 'receipt-1',
    });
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
});
