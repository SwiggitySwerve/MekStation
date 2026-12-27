/** Checkpoints may name a branch; the rebuild keeps rows, trigger and index. */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { REPLAY_CHECKPOINTS_BRANCH_MIGRATION } from '../SQLiteService.replayCheckpointsBranch.migration';

const NOW = '2026-09-02T00:00:00.000Z';
const FINGERPRINT = 'f'.repeat(64);
const TAIL_DIGEST = 'a'.repeat(64);
const STATE_DIGEST = 'b'.repeat(64);

const CHECKPOINT_INSERT = `
  INSERT INTO replay_checkpoints (
    checkpoint_id, stream_id, branch_id, revision,
    schema_pipeline_fingerprint, projector_id, projector_version,
    source_tail_digest, state_digest, state_json, recorded_at
  ) VALUES (@checkpointId, 'campaign-ckpt', @branchId, @revision,
    '${FINGERPRINT}', 'campaign.authoritative', 1,
    '${TAIL_DIGEST}', '${STATE_DIGEST}', '{"balance":1}', '${NOW}')`;

/** Every stored checkpoint row as name and value pairs, in column order. */
function checkpointEntries(db: Database.Database) {
  return db
    .prepare(`SELECT * FROM replay_checkpoints ORDER BY checkpoint_id`)
    .all()
    .map((row) => Object.entries(row as Record<string, unknown>));
}

/** This table's triggers and indexes, name to exact stored text. */
function schemaObjects(db: Database.Database): Record<string, string> {
  const rows = db
    .prepare(
      `SELECT name, sql FROM sqlite_master
        WHERE tbl_name = 'replay_checkpoints' AND sql IS NOT NULL
          AND type IN ('trigger', 'index')
        ORDER BY name`,
    )
    .all() as { name: string; sql: string }[];
  return Object.fromEntries(rows.map((row) => [row.name, row.sql]));
}

describe('replay checkpoint branch pin', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'checkpoint-branch-pin-'));
    dbPath = path.join(dir, 'checkpoints.db');
    resetSQLiteService();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /** The fully migrated database the service hands production. */
  function database(): Database.Database {
    getSQLiteService({ path: dbPath }).initialize();
    return getSQLiteService().getDatabase();
  }

  /** The database one step short of the branch migration. */
  function openBeforeMigration(): Database.Database {
    getSQLiteService({
      path: dbPath,
      maxMigrationVersion: REPLAY_CHECKPOINTS_BRANCH_MIGRATION.version - 1,
    }).initialize();
    return getSQLiteService().getDatabase();
  }

  it('R1: a checkpoint on a candidate branch is storable', () => {
    const db = database();

    db.prepare(CHECKPOINT_INSERT).run({
      checkpointId: 'ckpt-candidate',
      branchId: '0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f',
      revision: 4,
    });

    expect(
      db
        .prepare(
          `SELECT branch_id AS branchId FROM replay_checkpoints
            WHERE checkpoint_id = 'ckpt-candidate'`,
        )
        .get(),
    ).toEqual({ branchId: '0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f' });
  });

  it('R2: a blank branch id is still refused - the pin narrowed', () => {
    const db = database();

    expect(() =>
      db
        .prepare(CHECKPOINT_INSERT)
        .run({ checkpointId: 'ckpt-blank', branchId: '   ', revision: 4 }),
    ).toThrow(/CHECK constraint failed/);
  });

  it('R3: root-era rows come through the rebuild unchanged', () => {
    const db = openBeforeMigration();
    db.prepare(CHECKPOINT_INSERT).run({
      checkpointId: 'ckpt-root-4',
      branchId: 'root',
      revision: 4,
    });
    db.prepare(CHECKPOINT_INSERT).run({
      checkpointId: 'ckpt-root-7',
      branchId: 'root',
      revision: 7,
    });
    const before = checkpointEntries(db);
    resetSQLiteService();

    expect(checkpointEntries(database())).toStrictEqual(before);
  });

  it('R4: the write-once trigger survives with an identical body', () => {
    const before = schemaObjects(openBeforeMigration());
    resetSQLiteService();
    const db = database();

    expect(schemaObjects(db)).toStrictEqual(before);
    expect(Object.keys(before)).toContain('replay_checkpoints_no_update');

    db.prepare(CHECKPOINT_INSERT).run({
      checkpointId: 'ckpt-immutable',
      branchId: 'candidate-1',
      revision: 4,
    });
    expect(() =>
      db
        .prepare(
          `UPDATE replay_checkpoints SET state_json = '{"balance":2}'
            WHERE checkpoint_id = 'ckpt-immutable'`,
        )
        .run(),
    ).toThrow(/write-once/);
  });

  it('R6: the migration ledger pins the head version explicitly', () => {
    const db = database();

    // Finding #54: `MIGRATIONS.length - 1` and `max(version)` both
    // self-adjust, so neither can kill a dropped migration.
    expect(
      db.prepare('SELECT MAX(version) AS version FROM migrations').get(),
    ).toEqual({ version: 38 });
  });
});
