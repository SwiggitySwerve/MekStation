import { digest, nonempty, safeNonnegative } from './migrationChecks';

/**
 * What a correction makes out of date. Entries are written first and the header
 * last, because the header seals the list: nothing is changed after it. The
 * store checks `entry_count` and `manifest_digest`, since SQLite cannot hash.
 * The candidate branch's status is deliberately not constrained.
 */

/** The closed kinds of migration 25; migration 30 widens them. */
const EVENT_HISTORY_ARTIFACT_KINDS = [
  'replay',
  'export',
  'checkpoint',
  'projection',
] as const;

const artifactKindList = EVENT_HISTORY_ARTIFACT_KINDS.map(
  (kind) => `'${kind}'`,
).join(', ');

export const EVENT_HISTORY_ARTIFACT_MANIFEST_MIGRATION = {
  version: 25,
  name: 'event_history_artifact_manifest_schema',
  up: `
    CREATE TABLE IF NOT EXISTS event_history_artifact_manifest_entries (
      stream_type         TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id           TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      candidate_branch_id TEXT NOT NULL
                            CHECK (${nonempty('candidate_branch_id')}),
      artifact_kind       TEXT NOT NULL
                            CHECK (artifact_kind IN (${artifactKindList})),
      artifact_id         TEXT NOT NULL CHECK (${nonempty('artifact_id')}),
      -- The revision whose replacement makes this artifact stale.
      source_revision     INTEGER NOT NULL
                            CHECK (${safeNonnegative('source_revision')}),
      PRIMARY KEY (stream_type, stream_id, candidate_branch_id,
                   artifact_kind, artifact_id),
      FOREIGN KEY (stream_type, stream_id, candidate_branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS event_history_artifact_manifests (
      stream_type         TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id           TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      candidate_branch_id TEXT NOT NULL
                            CHECK (${nonempty('candidate_branch_id')}),
      -- Digest of the canonical entry list this header seals.
      manifest_digest     TEXT NOT NULL CHECK (${digest('manifest_digest')}),
      entry_count         INTEGER NOT NULL
                            CHECK (${safeNonnegative('entry_count')}),
      derived_at          TEXT NOT NULL CHECK (${nonempty('derived_at')}),
      PRIMARY KEY (stream_type, stream_id, candidate_branch_id),
      FOREIGN KEY (stream_type, stream_id, candidate_branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
    );

    -- The seal. Once a candidate's header exists its list is closed, so
    -- the blast radius reviewed before activation is the one that stands.
    CREATE TRIGGER IF NOT EXISTS event_history_artifact_manifest_sealed
      BEFORE INSERT ON event_history_artifact_manifest_entries
      WHEN EXISTS (
        SELECT 1 FROM event_history_artifact_manifests AS sealed
        WHERE sealed.stream_type = NEW.stream_type
          AND sealed.stream_id = NEW.stream_id
          AND sealed.candidate_branch_id = NEW.candidate_branch_id)
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_artifact_manifest is sealed; entries are closed');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_artifact_manifests_no_update
      BEFORE UPDATE ON event_history_artifact_manifests
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_artifact_manifests are immutable');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_artifact_manifests_no_delete
      BEFORE DELETE ON event_history_artifact_manifests
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_artifact_manifests are immutable');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_artifact_entries_no_update
      BEFORE UPDATE ON event_history_artifact_manifest_entries
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_artifact_manifest entries are immutable');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_artifact_entries_no_delete
      BEFORE DELETE ON event_history_artifact_manifest_entries
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_artifact_manifest entries are immutable');
      END;
  `,
} as const;
