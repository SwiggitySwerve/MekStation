/**
 * The campaign as it was saved before each battle counted, for correcting that
 * battle later (`CampaignBattleSaves.ts`). `save` is the compressed copy;
 * `battle_ids` are the battles the next save counted. No foreign key into
 * campaigns: `deleteCampaign` removes the rows.
 */
export const CAMPAIGN_BATTLE_SAVES_MIGRATION = {
  version: 38,
  name: 'campaign_battle_saves_schema',
  up: `
    CREATE TABLE IF NOT EXISTS campaign_battle_saves (
      campaign_id TEXT NOT NULL CHECK (length(trim(campaign_id)) > 0),
      version     INTEGER NOT NULL,
      battle_ids  TEXT NOT NULL CHECK (json_valid(battle_ids)),
      save        BLOB NOT NULL,
      PRIMARY KEY (campaign_id, version)
    );
  `,
};
