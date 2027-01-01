/**
 * What tells a campaign that was deleted here from one that was never stored
 * here. Neither has a record; only the first may not be hosted.
 */
import type Database from 'better-sqlite3';

import { tableExists } from '@/services/persistence/sqliteSchema';

import { readCampaignMigrationMarker } from './CampaignMigrationMarkerStore';
import { hasSoloBinding } from './SoloCampaignStore';

export function hasCampaignRecord(
  db: Database.Database,
  campaignId: string,
): boolean {
  return (
    tableExists(db, 'campaigns') &&
    !!db.prepare('SELECT 1 FROM campaigns WHERE id = ? LIMIT 1').get(campaignId)
  );
}

/**
 * Whether an authority marker, solo binding, rule receipt or rule migration
 * decision names this id. They come with a stored record, and deleting the
 * record leaves them. Journal events are not asked for: the host of a campaign
 * that was never stored here writes those too.
 */
export function hasStoredCampaignTrace(
  db: Database.Database,
  campaignId: string,
): boolean {
  return (
    readCampaignMigrationMarker(campaignId, db).kind !== 'not_found' ||
    hasSoloBinding(db, campaignId) ||
    (tableExists(db, 'solo_rule_receipts') &&
      !!db
        .prepare(
          'SELECT 1 FROM solo_rule_receipts WHERE campaign_id = ? LIMIT 1',
        )
        .get(campaignId)) ||
    (tableExists(db, 'campaign_battle_rule_migrations') &&
      !!db
        .prepare(
          'SELECT 1 FROM campaign_battle_rule_migrations WHERE campaignId = ? LIMIT 1',
        )
        .get(campaignId))
  );
}

/** Whether this campaign was stored here and has no record any more. */
export function isDeletedCampaign(
  db: Database.Database,
  campaignId: string,
): boolean {
  return (
    !hasCampaignRecord(db, campaignId) && hasStoredCampaignTrace(db, campaignId)
  );
}
