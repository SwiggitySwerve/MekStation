import {
  digest,
  nonempty,
  safeNonnegative,
  safePositive,
} from './migrationChecks';

/**
 * Saved states to start a replay from. A row is a cache: it is never changed, but
 * may be deleted. The store checks the state digest, as SQLite cannot hash. The
 * unique key also serves selection of the newest compatible revision.
 */
export const REPLAY_CHECKPOINTS_MIGRATION = {
  version: 10,
  name: 'replay_checkpoints_schema',
  up: `
    CREATE TABLE IF NOT EXISTS replay_checkpoints (
      checkpoint_id TEXT PRIMARY KEY NOT NULL CHECK (${nonempty('checkpoint_id')}),
      stream_id TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      branch_id TEXT NOT NULL CHECK (branch_id = 'root'),
      revision INTEGER NOT NULL CHECK (${safeNonnegative('revision')}),
      schema_pipeline_fingerprint TEXT NOT NULL
        CHECK (${digest('schema_pipeline_fingerprint')}),
      projector_id TEXT NOT NULL CHECK (${nonempty('projector_id')}),
      projector_version INTEGER NOT NULL
        CHECK (${safePositive('projector_version')}),
      source_tail_digest TEXT NOT NULL
        CHECK (${digest('source_tail_digest')}),
      state_digest TEXT NOT NULL CHECK (${digest('state_digest')}),
      state_json TEXT NOT NULL CHECK (length(state_json) > 0),
      recorded_at TEXT NOT NULL CHECK (${nonempty('recorded_at')}),
      UNIQUE (
        stream_id, branch_id, projector_id, projector_version,
        schema_pipeline_fingerprint, revision
      )
    );

    CREATE TRIGGER IF NOT EXISTS replay_checkpoints_no_update
      BEFORE UPDATE ON replay_checkpoints
      BEGIN
        SELECT RAISE(ABORT, 'replay_checkpoints rows are write-once; discard and re-record');
      END;
  `,
};
