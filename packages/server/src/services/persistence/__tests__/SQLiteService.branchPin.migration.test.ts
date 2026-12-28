/** The journal takes any branch name that is not blank. */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const NOW = '2026-09-02T00:00:00.000Z';
const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);

const BATCH_INSERT = `
  INSERT INTO event_journal_batches (
    command_id, command_digest, canonicalizer_version,
    stream_type, stream_id, branch_id, event_count,
    first_stream_revision, last_stream_revision,
    first_commit_position, last_commit_position, recorded_at
  ) VALUES (@commandId, @commandDigest, 1,
    'campaign', 'campaign-pin', @branchId, 1,
    @position, @position, @position, @position, @recordedAt)`;

const EVENT_INSERT = `
  INSERT INTO event_journal_events (
    event_id, command_id, stream_type, stream_id, branch_id,
    stream_revision, commit_position, command_index,
    event_type, event_version, correlation_id,
    actor_kind, actor_id, authority_type, authority_id,
    occurred_at, recorded_at, canonicalizer_version,
    previous_stream_event_digest, event_digest, payload_json
  ) VALUES (@eventId, @commandId, 'campaign', 'campaign-pin', @branchId,
    @position, @position, @position, 'probe_event', 1, 'corr-1',
    'system', 'pin-test', 'campaign', 'campaign-pin',
    @recordedAt, @recordedAt, 1, @previousDigest, @eventDigest, '{"v":1}')`;

const HEAD_INSERT = `
  INSERT INTO event_journal_stream_heads (
    stream_type, stream_id, branch_id, stream_revision, event_digest
  ) VALUES ('campaign', 'campaign-pin', @branchId, @position, @eventDigest)`;

describe('journal branch pin', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'branch-pin-migration-'));
    dbPath = path.join(dir, 'journal.db');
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

  function seedRootEra(db: Database.Database): void {
    db.prepare(BATCH_INSERT).run({
      commandId: 'cmd-root',
      commandDigest: DIGEST_A,
      branchId: 'root',
      position: 1,
      recordedAt: NOW,
    });
    db.prepare(EVENT_INSERT).run({
      eventId: 'evt-root',
      commandId: 'cmd-root',
      branchId: 'root',
      position: 1,
      previousDigest: null,
      eventDigest: DIGEST_B,
      recordedAt: NOW,
    });
    db.prepare(HEAD_INSERT).run({
      branchId: 'root',
      eventDigest: DIGEST_B,
      position: 1,
    });
  }

  it.each([
    [
      'event_journal_batches',
      BATCH_INSERT,
      {
        commandId: 'cmd-x',
        commandDigest: DIGEST_A,
        position: 2,
        recordedAt: NOW,
      },
    ],
    [
      'event_journal_events',
      EVENT_INSERT,
      {
        eventId: 'evt-x',
        commandId: 'cmd-root',
        position: 2,
        previousDigest: DIGEST_B,
        eventDigest: DIGEST_B,
        recordedAt: NOW,
      },
    ],
    [
      'event_journal_stream_heads',
      HEAD_INSERT,
      { eventDigest: DIGEST_B, position: 1 },
    ],
  ])(
    'row (b): %s accepts a non-root branch id at the schema level',
    (_table, statement, params) => {
      const db = database();
      seedRootEra(db);
      // Which branch a stream accepts is decided above the schema.
      expect(() =>
        db.prepare(statement).run({ ...params, branchId: 'candidate-1' }),
      ).not.toThrow();
    },
  );

  it.each([
    [
      'event_journal_batches',
      BATCH_INSERT,
      {
        commandId: 'cmd-y',
        commandDigest: DIGEST_A,
        position: 3,
        recordedAt: NOW,
      },
    ],
    [
      'event_journal_events',
      EVENT_INSERT,
      {
        eventId: 'evt-y',
        commandId: 'cmd-root',
        position: 3,
        previousDigest: DIGEST_B,
        eventDigest: DIGEST_B,
        recordedAt: NOW,
      },
    ],
    [
      'event_journal_stream_heads',
      HEAD_INSERT,
      { eventDigest: DIGEST_B, position: 1 },
    ],
  ])('%s still refuses a blank branch id', (_table, statement, params) => {
    const db = database();
    seedRootEra(db);
    expect(() =>
      db.prepare(statement).run({ ...params, branchId: '   ' }),
    ).toThrow(/CHECK constraint failed/);
  });
});
