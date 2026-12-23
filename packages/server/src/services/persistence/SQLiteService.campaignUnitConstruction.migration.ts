/**
 * Immutable construction assigned to a campaign roster unit
 * (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * One row per (campaign, roster unit): the design reference, its source,
 * the pinned custom version (canonical rows carry none) and the exact
 * JSON bytes the unit received at assignment. Editing or pruning the
 * source design later leaves this row unchanged.
 *
 * WRITE-ONCE. Rows are inserted and deleted, never updated; the trigger
 * refuses UPDATE so a later writer cannot swap the bytes under a roster
 * unit. `digest` is a sha256 over identity, version and bytes; SQLite
 * cannot hash, so the store checks it on read and the CHECK here only
 * pins its shape.
 *
 * ADDITIVE ONLY: no foreign key into campaigns. The campaign writer saves
 * with INSERT OR REPLACE, which deletes the old row and would cascade a
 * delete through any foreign key.
 */

const MAX_SAFE_INTEGER = 9007199254740991;
const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const CAMPAIGN_UNIT_CONSTRUCTION_MIGRATION = {
  version: 36,
  name: 'campaign_unit_construction_schema',
  up: `
    -- A lost copy must remain distinguishable from an unbound legacy unit.
    CREATE TABLE IF NOT EXISTS campaign_unit_assignment (
      campaign_id TEXT NOT NULL,
      unit_id TEXT NOT NULL,
      digest TEXT NOT NULL,
      PRIMARY KEY (campaign_id, unit_id)
    );

    CREATE TABLE IF NOT EXISTS campaign_unit_construction (
      campaign_id    TEXT NOT NULL CHECK (${nonempty('campaign_id')}),
      unit_id        TEXT NOT NULL CHECK (${nonempty('unit_id')}),
      unit_ref       TEXT NOT NULL CHECK (${nonempty('unit_ref')}),
      unit_source    TEXT NOT NULL CHECK (unit_source IN ('canonical', 'custom')),
      source_version INTEGER,
      data           TEXT NOT NULL CHECK (length(data) > 0),
      digest         TEXT NOT NULL
                       CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
      PRIMARY KEY (campaign_id, unit_id),
      CHECK (
        (unit_source = 'canonical' AND source_version IS NULL)
        OR (
          unit_source = 'custom'
          AND typeof(source_version) = 'integer'
          AND source_version BETWEEN 1 AND ${MAX_SAFE_INTEGER}
        )
      )
    );

    CREATE TRIGGER IF NOT EXISTS campaign_unit_construction_no_update
      BEFORE UPDATE ON campaign_unit_construction
      BEGIN
        SELECT RAISE(ABORT, 'campaign_unit_construction rows are write-once');
      END;
  `,
};
