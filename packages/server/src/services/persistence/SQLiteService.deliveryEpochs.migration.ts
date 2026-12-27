import {
  hex32,
  MAX_SAFE_INTEGER,
  nonempty,
  safePositive,
} from './migrationChecks';

/**
 * membershipRevision is an epoch HASH (non-monotonic). It must be a
 * whole integer but is not required to be positive.
 */
const membershipRevision = (column: string): string =>
  `typeof(${column}) = 'integer' AND ${column} BETWEEN ${-MAX_SAFE_INTEGER} AND ${MAX_SAFE_INTEGER}`;

/**
 * Numbers handed to a viewer. A generation starts at 1 and goes up by one; a
 * missing generation row means 1. Mapping sequences are never reused, and the
 * unique key makes resolving safe by insert then read.
 */
export const DELIVERY_EPOCHS_MIGRATION = {
  version: 13,
  name: 'delivery_epochs_schema',
  up: `
    CREATE TABLE IF NOT EXISTS delivery_epoch (
      delivery_epoch_id TEXT PRIMARY KEY NOT NULL CHECK (${hex32('delivery_epoch_id')}),
      principal_id TEXT NOT NULL CHECK (${nonempty('principal_id')}),
      campaign_session_id TEXT NOT NULL CHECK (${nonempty('campaign_session_id')}),
      participant_id TEXT NOT NULL CHECK (${nonempty('participant_id')}),
      membership_revision INTEGER NOT NULL CHECK (${membershipRevision('membership_revision')}),
      stream_type TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      projector_version INTEGER NOT NULL CHECK (${safePositive('projector_version')}),
      effective_generation INTEGER NOT NULL CHECK (${safePositive('effective_generation')}),
      created_at TEXT NOT NULL CHECK (${nonempty('created_at')}),
      UNIQUE (
        principal_id,
        campaign_session_id,
        participant_id,
        membership_revision,
        stream_type,
        stream_id,
        projector_version,
        effective_generation
      )
    );

    CREATE TRIGGER IF NOT EXISTS delivery_epoch_no_update
      BEFORE UPDATE ON delivery_epoch
      BEGIN
        SELECT RAISE(ABORT, 'delivery_epoch rows are append-only');
      END;

    CREATE TRIGGER IF NOT EXISTS delivery_epoch_no_delete
      BEFORE DELETE ON delivery_epoch
      BEGIN
        SELECT RAISE(ABORT, 'delivery_epoch rows are append-only');
      END;

    CREATE TABLE IF NOT EXISTS delivery_event_mapping (
      delivery_epoch_id TEXT NOT NULL CHECK (${hex32('delivery_epoch_id')}),
      projected_event_identity TEXT NOT NULL CHECK (${nonempty('projected_event_identity')}),
      delivery_sequence INTEGER NOT NULL CHECK (${safePositive('delivery_sequence')}),
      created_at TEXT NOT NULL CHECK (${nonempty('created_at')}),
      UNIQUE (delivery_epoch_id, projected_event_identity),
      UNIQUE (delivery_epoch_id, delivery_sequence)
    );

    CREATE TRIGGER IF NOT EXISTS delivery_event_mapping_no_update
      BEFORE UPDATE ON delivery_event_mapping
      BEGIN
        SELECT RAISE(ABORT, 'delivery_event_mapping rows are append-only');
      END;

    CREATE TRIGGER IF NOT EXISTS delivery_event_mapping_no_delete
      BEFORE DELETE ON delivery_event_mapping
      BEGIN
        SELECT RAISE(ABORT, 'delivery_event_mapping rows are append-only');
      END;

    CREATE TABLE IF NOT EXISTS delivery_generation (
      campaign_session_id TEXT NOT NULL CHECK (${nonempty('campaign_session_id')}),
      stream_type TEXT NOT NULL CHECK (${nonempty('stream_type')}),
      stream_id TEXT NOT NULL CHECK (${nonempty('stream_id')}),
      effective_generation INTEGER NOT NULL CHECK (${safePositive('effective_generation')}),
      UNIQUE (campaign_session_id, stream_type, stream_id)
    );

    CREATE TRIGGER IF NOT EXISTS delivery_generation_insert_baseline
      BEFORE INSERT ON delivery_generation
      WHEN NEW.effective_generation != 1
      BEGIN
        SELECT RAISE(ABORT, 'delivery_generation inserts must start at 1; bump advances by 1');
      END;

    CREATE TRIGGER IF NOT EXISTS delivery_generation_bump_only
      BEFORE UPDATE ON delivery_generation
      WHEN NOT (
        OLD.campaign_session_id = NEW.campaign_session_id
        AND OLD.stream_type = NEW.stream_type
        AND OLD.stream_id = NEW.stream_id
        AND NEW.effective_generation = OLD.effective_generation + 1
      )
      BEGIN
        SELECT RAISE(ABORT, 'delivery_generation updates may only increment effective_generation by 1');
      END;

    CREATE TRIGGER IF NOT EXISTS delivery_generation_no_delete
      BEFORE DELETE ON delivery_generation
      BEGIN
        SELECT RAISE(ABORT, 'delivery_generation rows may not be deleted');
      END;
  `,
};
