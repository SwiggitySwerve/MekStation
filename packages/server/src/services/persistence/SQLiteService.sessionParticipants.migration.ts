/**
 * Who belongs to a session. Leaving sets a time; the row stays. One active game
 * master at a time. The player limit lives in the store because SQLite cannot
 * count.
 */

const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const CAMPAIGN_SESSION_PARTICIPANTS_MIGRATION = {
  version: 17,
  name: 'campaign_session_participant_schema',
  up: `
    CREATE TABLE IF NOT EXISTS campaign_session_participant (
      campaign_id    TEXT NOT NULL CHECK (${nonempty('campaign_id')}),
      session_id     TEXT NOT NULL CHECK (${nonempty('session_id')}),
      participant_id TEXT NOT NULL CHECK (${nonempty('participant_id')}),
      seat           TEXT NOT NULL CHECK (seat IN ('gm', 'player')),
      bound_at       TEXT NOT NULL CHECK (${nonempty('bound_at')}),
      revoked_at     TEXT,
      PRIMARY KEY (campaign_id, session_id, participant_id)
    );

    -- At most one ACTIVE gm per session. Partial, so a revoked gm does
    -- not block their replacement - which is the whole point of keeping
    -- the revoked row rather than deleting it.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_session_single_gm
      ON campaign_session_participant (campaign_id, session_id)
      WHERE seat = 'gm' AND revoked_at IS NULL;

    CREATE INDEX IF NOT EXISTS idx_campaign_session_active
      ON campaign_session_participant (campaign_id, session_id)
      WHERE revoked_at IS NULL;
  `,
};
