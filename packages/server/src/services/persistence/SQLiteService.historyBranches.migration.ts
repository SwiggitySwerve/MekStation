import {
  digest,
  nonempty,
  safeNonnegative,
  safePositive,
} from './migrationChecks';

/**
 * Which branch of a history counts. These tables hold lineage, never events,
 * which stay in the journal. The effective head names the branch in force. The
 * status trigger is a coarse guard beside `EventHistoryBranchContract`.
 */

/**
 * The digest of an empty history. A literal because persistence must not import
 * `lib/events`; the branch store test proves it equals the derivation.
 */
export const EVENT_HISTORY_GENESIS_DIGEST_LITERAL =
  '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945';

/** Rank ladder used by the monotonic-status trigger. */
const statusRank = (column: string): string =>
  `(CASE ${column}
      WHEN 'building' THEN 1
      WHEN 'waiting-effects' THEN 2
      WHEN 'blocked' THEN 3
      WHEN 'effective' THEN 4
      WHEN 'superseded' THEN 5
    END)`;

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/**
 * One root branch for each stream that already has events, with its stored
 * generation. A rerun inserts nothing. The generation is read from
 * `match_authority_baseline` (1 without one) and never derived from
 * `stream_revision`, which would record an activation nobody made.
 */
export const EVENT_HISTORY_GENESIS_BACKFILL_SQL = `
  INSERT INTO event_history_branches (
    stream_type, stream_id, branch_id, parent_branch_id, ancestor_depth,
    base_revision, base_event_id, base_digest, status, created_by,
    reason, created_at
  )
  SELECT head.stream_type, head.stream_id, head.branch_id, NULL, 0,
         0, NULL, '${EVENT_HISTORY_GENESIS_DIGEST_LITERAL}', 'effective',
         'migration', 'genesis branch backfilled for an existing linear stream',
         ${NOW}
  FROM event_journal_stream_heads AS head
  WHERE NOT EXISTS (
    SELECT 1 FROM event_history_branches AS branch
    WHERE branch.stream_type = head.stream_type
      AND branch.stream_id = head.stream_id
  );

  INSERT INTO event_history_effective_heads (
    stream_type, stream_id, branch_id, effective_generation, installed_at
  )
  SELECT head.stream_type, head.stream_id, head.branch_id,
         COALESCE(
           (SELECT baseline.effective_generation
            FROM match_authority_baseline AS baseline
            WHERE baseline.stream_type = head.stream_type
              AND baseline.stream_id = head.stream_id),
           1
         ),
         ${NOW}
  FROM event_journal_stream_heads AS head
  WHERE NOT EXISTS (
    SELECT 1 FROM event_history_effective_heads AS effective
    WHERE effective.stream_type = head.stream_type
      AND effective.stream_id = head.stream_id
  );
`;

export const EVENT_HISTORY_BRANCHES_MIGRATION = {
  version: 23,
  name: 'event_history_branches_schema',
  up: `
    CREATE TABLE IF NOT EXISTS event_history_branches (
      stream_type      TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id        TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      branch_id        TEXT NOT NULL CHECK (${nonempty('branch_id')}),
      parent_branch_id TEXT CHECK (parent_branch_id IS NULL OR (${nonempty('parent_branch_id')})),
      ancestor_depth   INTEGER NOT NULL CHECK (${safeNonnegative('ancestor_depth')}),
      base_revision    INTEGER NOT NULL CHECK (${safeNonnegative('base_revision')}),
      base_event_id    TEXT CHECK (base_event_id IS NULL OR (${nonempty('base_event_id')})),
      base_digest      TEXT NOT NULL CHECK (${digest('base_digest')}),
      status           TEXT NOT NULL CHECK (
                         status IN ('building', 'waiting-effects', 'blocked',
                                    'effective', 'superseded')),
      created_by       TEXT NOT NULL CHECK (${nonempty('created_by')}),
      reason           TEXT NOT NULL CHECK (${nonempty('reason')}),
      created_at       TEXT NOT NULL CHECK (${nonempty('created_at')}),
      PRIMARY KEY (stream_type, stream_id, branch_id),
      -- Depth and parentage are one fact: only the root has neither.
      CHECK ((ancestor_depth = 0) = (parent_branch_id IS NULL)),
      -- Root genesis semantics: no base event, revision 0.
      CHECK (parent_branch_id IS NOT NULL
             OR (base_revision = 0 AND base_event_id IS NULL)),
      -- A child anchors to a real event on its parent.
      CHECK (parent_branch_id IS NULL
             OR (base_event_id IS NOT NULL AND base_revision >= 1)),
      CHECK (parent_branch_id IS NULL OR parent_branch_id <> branch_id),
      FOREIGN KEY (stream_type, stream_id, parent_branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
    );

    -- Exactly one effective branch per stream.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_event_history_branches_one_effective
      ON event_history_branches(stream_type, stream_id)
      WHERE status = 'effective';

    CREATE INDEX IF NOT EXISTS idx_event_history_branches_parent
      ON event_history_branches(stream_type, stream_id, parent_branch_id);

    CREATE TABLE IF NOT EXISTS event_history_effective_heads (
      stream_type          TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id            TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      branch_id            TEXT NOT NULL CHECK (${nonempty('branch_id')}),
      effective_generation INTEGER NOT NULL
                             CHECK (${safePositive('effective_generation')}),
      installed_at         TEXT NOT NULL CHECK (${nonempty('installed_at')}),
      PRIMARY KEY (stream_type, stream_id),
      FOREIGN KEY (stream_type, stream_id, branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS event_history_supersessions (
      stream_type            TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id              TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      superseded_branch_id   TEXT NOT NULL
                               CHECK (${nonempty('superseded_branch_id')}),
      replacement_branch_id  TEXT NOT NULL
                               CHECK (${nonempty('replacement_branch_id')}),
      prior_generation       INTEGER NOT NULL
                               CHECK (${safePositive('prior_generation')}),
      replacement_generation INTEGER NOT NULL
                               CHECK (${safePositive('replacement_generation')}),
      reason                 TEXT NOT NULL CHECK (${nonempty('reason')}),
      recorded_at            TEXT NOT NULL CHECK (${nonempty('recorded_at')}),
      PRIMARY KEY (stream_type, stream_id, superseded_branch_id),
      -- Activation increments the generation by exactly one.
      CHECK (replacement_generation = prior_generation + 1),
      CHECK (superseded_branch_id <> replacement_branch_id),
      FOREIGN KEY (stream_type, stream_id, superseded_branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
      FOREIGN KEY (stream_type, stream_id, replacement_branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
    );

    -- Same-stream acyclic ancestry: the parent must already exist, in this
    -- stream, at exactly one less depth.
    CREATE TRIGGER IF NOT EXISTS event_history_branches_ancestry_guard
      BEFORE INSERT ON event_history_branches
      WHEN NEW.parent_branch_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM event_history_branches AS parent
        WHERE parent.stream_type = NEW.stream_type
          AND parent.stream_id = NEW.stream_id
          AND parent.branch_id = NEW.parent_branch_id
          AND parent.ancestor_depth = NEW.ancestor_depth - 1)
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_branches ancestry must be same-stream and acyclic');
      END;

    -- Lineage is immutable; only status may move.
    CREATE TRIGGER IF NOT EXISTS event_history_branches_immutable_lineage
      BEFORE UPDATE ON event_history_branches
      WHEN NEW.stream_type <> OLD.stream_type
        OR NEW.stream_id <> OLD.stream_id
        OR NEW.branch_id <> OLD.branch_id
        OR NEW.ancestor_depth <> OLD.ancestor_depth
        OR NEW.base_revision <> OLD.base_revision
        OR NEW.base_digest <> OLD.base_digest
        OR NEW.created_by <> OLD.created_by
        OR NEW.reason <> OLD.reason
        OR NEW.created_at <> OLD.created_at
        OR COALESCE(NEW.parent_branch_id, '') <> COALESCE(OLD.parent_branch_id, '')
        OR COALESCE(NEW.base_event_id, '') <> COALESCE(OLD.base_event_id, '')
      BEGIN
        SELECT RAISE(ABORT, 'event_history_branches lineage is immutable');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_branches_no_delete
      BEFORE DELETE ON event_history_branches
      BEGIN
        SELECT RAISE(ABORT, 'event_history_branches lineage is immutable');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_branches_status_monotonic
      BEFORE UPDATE OF status ON event_history_branches
      WHEN ${statusRank('NEW.status')} <= ${statusRank('OLD.status')}
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_branches status must advance monotonically');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_supersessions_no_update
      BEFORE UPDATE ON event_history_supersessions
      BEGIN
        SELECT RAISE(ABORT, 'event_history_supersessions are immutable');
      END;

    CREATE TRIGGER IF NOT EXISTS event_history_supersessions_no_delete
      BEFORE DELETE ON event_history_supersessions
      BEGIN
        SELECT RAISE(ABORT, 'event_history_supersessions are immutable');
      END;

    ${EVENT_HISTORY_GENESIS_BACKFILL_SQL}
  `,
} as const;
