/**
 * What a session must remember over a restart. These are session facts, so they
 * are not copied to every seat; readiness itself is computed again.
 */

const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const CAMPAIGN_SESSION_STATE_MIGRATION = {
  version: 20,
  name: 'campaign_session_schema',
  up: `
    -- NULL active_branch means the genesis/default branch.
    CREATE TABLE IF NOT EXISTS campaign_session (
      campaign_id         TEXT    NOT NULL CHECK (${nonempty('campaign_id')}),
      session_id          TEXT    NOT NULL CHECK (${nonempty('session_id')}),
      readiness_revision  INTEGER NOT NULL DEFAULT 0
                            CHECK (readiness_revision >= 0),
      active_branch       TEXT    CHECK (
                            active_branch IS NULL OR ${nonempty('active_branch')}
                          ),
      PRIMARY KEY (campaign_id, session_id)
    );
  `,
};
