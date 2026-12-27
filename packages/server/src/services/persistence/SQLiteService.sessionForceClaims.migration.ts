/**
 * The first participant to claim a force for a mission keeps it: the primary key
 * is the rule, and it survives a restart.
 */

const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const CAMPAIGN_SESSION_FORCE_CLAIMS_MIGRATION = {
  version: 19,
  name: 'campaign_session_force_claim_schema',
  up: `
    CREATE TABLE IF NOT EXISTS campaign_session_force_claim (
      campaign_id    TEXT NOT NULL CHECK (${nonempty('campaign_id')}),
      session_id     TEXT NOT NULL CHECK (${nonempty('session_id')}),
      mission_id     TEXT NOT NULL CHECK (${nonempty('mission_id')}),
      force_id       TEXT NOT NULL CHECK (${nonempty('force_id')}),
      participant_id TEXT NOT NULL CHECK (${nonempty('participant_id')}),
      claimed_at     TEXT NOT NULL CHECK (${nonempty('claimed_at')}),
      PRIMARY KEY (campaign_id, session_id, mission_id, force_id)
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_session_force_claim_participant
      ON campaign_session_force_claim
      (campaign_id, session_id, mission_id, participant_id);
  `,
};
