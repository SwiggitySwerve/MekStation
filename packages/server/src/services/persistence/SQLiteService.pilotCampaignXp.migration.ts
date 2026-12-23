/**
 * How much of a campaign's experience a pilot's own total already holds.
 *
 * One row per (pilot, campaign): `credited` is the campaign's lifetime count
 * for the pilot when it was last added to `pilots.xp`. The count only grows,
 * so a later request adds the difference and a repeated one adds nothing.
 * There is no foreign key into campaigns (a campaign can live in the browser
 * only); deleting the pilot deletes the rows.
 */
export const PILOT_CAMPAIGN_XP_MIGRATION = {
  version: 37,
  name: 'pilot_campaign_xp_schema',
  up: `
    CREATE TABLE IF NOT EXISTS pilot_campaign_xp (
      pilot_id    TEXT NOT NULL REFERENCES pilots(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL CHECK (length(trim(campaign_id)) > 0),
      credited    INTEGER NOT NULL CHECK (credited >= 0),
      PRIMARY KEY (pilot_id, campaign_id)
    );
  `,
};
