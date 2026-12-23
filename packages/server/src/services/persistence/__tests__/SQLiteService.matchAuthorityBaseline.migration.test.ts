/**
 * The match authority baseline table refuses to be rewritten.
 *
 * This proves the property that only the database can enforce: a second
 * write for the same match FAILS rather than replacing the row.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const BASELINE = {
  streamType: 'match' as const,
  streamId: 'match-immutable',
  branchId: 'main',
  revision: 4,
  digest: 'digest-abc',
  effectiveGeneration: 1,
  source: 'retained-log' as const,
  firstRetainedRevision: 0,
  importedAt: '2026-08-25T00:00:00.000Z',
};

/** Writes one baseline row straight into the migrated table. */
function insertBaseline(baseline: typeof BASELINE): void {
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO match_authority_baseline (
         stream_id, stream_type, branch_id, revision, digest,
         effective_generation, source, first_retained_revision, imported_at
       ) VALUES (
         @streamId, @streamType, @branchId, @revision, @digest,
         @effectiveGeneration, @source, @firstRetainedRevision, @importedAt
       )`,
    )
    .run(baseline);
}

/** The stored revision for a match, or undefined when it has no row. */
function readRevision(streamId: string): unknown {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT revision FROM match_authority_baseline WHERE stream_id = ?`,
    )
    .pluck()
    .get(streamId);
}

describe('match_authority_baseline migration', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-baseline-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'test.db') }).initialize();
  });

  afterEach(() => {
    resetSQLiteService();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses a second baseline for the same match', () => {
    insertBaseline(BASELINE);

    expect(() => insertBaseline({ ...BASELINE, revision: 99 })).toThrow();
    expect(readRevision('match-immutable')).toBe(4);
  });

  it('rejects a source the schema does not know', () => {
    // The label is what tells a later reader whether a prefix is
    // missing. A free-text column would let a typo read as "complete".
    expect(() =>
      insertBaseline({
        ...BASELINE,
        streamId: 'match-bad-source',
        source: 'guessed' as unknown as 'retained-log',
      }),
    ).toThrow(/CHECK constraint/);
  });
});
