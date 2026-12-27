/**
 * The last number each participant has confirmed, with the epoch it belongs to:
 * sequences compare only within one epoch. A cursor gives no membership.
 */

const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const CAMPAIGN_PARTICIPANT_CURSORS_MIGRATION = {
  version: 16,
  name: 'campaign_participant_cursor_schema',
  up: `
    CREATE TABLE IF NOT EXISTS campaign_participant_cursor (
      campaign_id TEXT NOT NULL CHECK (${nonempty('campaign_id')}),
      grant_id TEXT NOT NULL CHECK (${nonempty('grant_id')}),
      participant_id TEXT NOT NULL CHECK (${nonempty('participant_id')}),
      delivery_epoch_id TEXT NOT NULL CHECK (${nonempty('delivery_epoch_id')}),
      acked_sequence INTEGER NOT NULL CHECK (acked_sequence >= 0),
      updated_at TEXT NOT NULL CHECK (${nonempty('updated_at')}),
      PRIMARY KEY (campaign_id, grant_id, participant_id)
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_participant_cursor_epoch
      ON campaign_participant_cursor (delivery_epoch_id);
  `,
};
