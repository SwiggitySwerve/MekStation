import {
  digest,
  hex32,
  nonempty,
  safeNonnegative,
  safePositive,
} from './migrationChecks';

/**
 * Correction leases. Rows stay after they end, because the next fencing epoch is
 * the stream's highest one plus one. Expiry is stored but never checked in SQL:
 * the domain clock decides whether a lease is live.
 */

const IMMUTABLE_LEASE_COLUMNS = [
  'stream_type',
  'stream_id',
  'lease_id',
  'owner',
  'actor',
  'reason',
  'fencing_epoch',
  'expected_branch_id',
  'expected_revision',
  'expected_digest',
  'expected_generation',
  'acquired_at_ms',
] as const;

const immutableLeaseGuard = (): string =>
  IMMUTABLE_LEASE_COLUMNS.map(
    (column) => `NEW.${column} <> OLD.${column}`,
  ).join('\n        OR ');

export const EVENT_HISTORY_CORRECTION_LEASES_MIGRATION = {
  version: 24,
  name: 'event_history_correction_leases_schema',
  up: `
    CREATE TABLE IF NOT EXISTS event_history_correction_leases (
      stream_type         TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id           TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      lease_id            TEXT NOT NULL CHECK (${hex32('lease_id')}),
      -- The process/session that holds the lease. Fencing compares this.
      owner               TEXT NOT NULL CHECK (${nonempty('owner')}),
      -- The principal who authorized the correction. Audit reads this.
      -- Deliberately separate from owner: the same GM may authorize a
      -- correction that two different hosts hold the lease for in turn.
      actor               TEXT NOT NULL CHECK (${nonempty('actor')}),
      reason              TEXT NOT NULL CHECK (${nonempty('reason')}),
      fencing_epoch       INTEGER NOT NULL
                            CHECK (${safePositive('fencing_epoch')}),
      -- The head the build is bound to. A mismatch at activation blocks
      -- rather than silently rebasing (design D2 risk row).
      expected_branch_id  TEXT NOT NULL
                            CHECK (${nonempty('expected_branch_id')}),
      expected_revision   INTEGER NOT NULL
                            CHECK (${safeNonnegative('expected_revision')}),
      expected_digest     TEXT NOT NULL CHECK (${digest('expected_digest')}),
      expected_generation INTEGER NOT NULL
                            CHECK (${safePositive('expected_generation')}),
      acquired_at_ms      INTEGER NOT NULL
                            CHECK (${safePositive('acquired_at_ms')}),
      expires_at_ms       INTEGER NOT NULL
                            CHECK (${safePositive('expires_at_ms')}),
      state               TEXT NOT NULL
                            CHECK (state IN ('active', 'released', 'expired')),
      PRIMARY KEY (stream_type, stream_id, lease_id),
      -- A lease that expires at or before it was acquired was never live.
      CHECK (expires_at_ms > acquired_at_ms),
      -- An epoch is spent once per stream, whatever happened to its lease.
      UNIQUE (stream_type, stream_id, fencing_epoch),
      FOREIGN KEY (stream_type, stream_id, expected_branch_id)
        REFERENCES event_history_branches(stream_type, stream_id, branch_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
    );

    -- At most one active lease per stream.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_event_history_correction_leases_one_active
      ON event_history_correction_leases(stream_type, stream_id)
      WHERE state = 'active';

    -- The fencing epoch climbs by exactly one, counting terminal rows, so
    -- takeover after expiry can never reuse the epoch it replaced.
    CREATE TRIGGER IF NOT EXISTS event_history_correction_leases_epoch_monotonic
      BEFORE INSERT ON event_history_correction_leases
      WHEN NEW.fencing_epoch <> COALESCE(
        (SELECT MAX(prior.fencing_epoch)
         FROM event_history_correction_leases AS prior
         WHERE prior.stream_type = NEW.stream_type
           AND prior.stream_id = NEW.stream_id), 0) + 1
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_correction_leases fencing epoch must increase by exactly one');
      END;

    -- Everything but expiry and state is frozen at acquisition. Renewal
    -- preserving the epoch (design D2) is exactly this trigger.
    CREATE TRIGGER IF NOT EXISTS event_history_correction_leases_immutable
      BEFORE UPDATE ON event_history_correction_leases
      WHEN ${immutableLeaseGuard()}
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_correction_leases identity is immutable');
      END;

    -- Renewal extends. Shortening an expiry would let an owner retire a
    -- lease without a state move, hiding the handover from the epoch ladder.
    CREATE TRIGGER IF NOT EXISTS event_history_correction_leases_expiry_extends_only
      BEFORE UPDATE ON event_history_correction_leases
      WHEN NEW.expires_at_ms < OLD.expires_at_ms
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_correction_leases expiry may only extend');
      END;

    -- Active is the only state a lease may leave, and it leaves once. A
    -- no-op 'active' -> 'active' write is refused too: a reaper that saw
    -- one row changed would otherwise believe it reclaimed a live lease.
    CREATE TRIGGER IF NOT EXISTS event_history_correction_leases_state_terminal
      BEFORE UPDATE OF state ON event_history_correction_leases
      WHEN OLD.state <> 'active' OR NEW.state = 'active'
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_correction_leases state moves from active to a terminal state exactly once');
      END;

    -- Dead leases are the epoch ledger; deleting one reopens a spent epoch.
    CREATE TRIGGER IF NOT EXISTS event_history_correction_leases_no_delete
      BEFORE DELETE ON event_history_correction_leases
      BEGIN
        SELECT RAISE(ABORT,
          'event_history_correction_leases are never deleted');
      END;
  `,
} as const;
