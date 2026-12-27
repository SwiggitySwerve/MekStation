/**
 * Where the journal of a match begins. Written once, so a rollback reader sees
 * what was imported. `source` marks a missing prefix; it is never invented.
 */

const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const MATCH_AUTHORITY_BASELINE_MIGRATION = {
  version: 18,
  name: 'match_authority_baseline_schema',
  up: `
    CREATE TABLE IF NOT EXISTS match_authority_baseline (
      stream_id               TEXT NOT NULL PRIMARY KEY
                                CHECK (${nonempty('stream_id')}),
      stream_type             TEXT NOT NULL CHECK (stream_type = 'match'),
      branch_id               TEXT NOT NULL CHECK (${nonempty('branch_id')}),
      revision                INTEGER NOT NULL CHECK (revision >= 0),
      digest                  TEXT NOT NULL CHECK (${nonempty('digest')}),
      effective_generation    INTEGER NOT NULL CHECK (effective_generation >= 1),
      source                  TEXT NOT NULL
                                CHECK (source IN ('retained-log', 'legacy-baseline')),
      first_retained_revision INTEGER NOT NULL
                                CHECK (first_retained_revision >= 0),
      imported_at             TEXT NOT NULL CHECK (${nonempty('imported_at')})
    );
  `,
};
