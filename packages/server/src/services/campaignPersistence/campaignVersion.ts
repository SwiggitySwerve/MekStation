import type Database from 'better-sqlite3';

import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { scanSQLiteStreamPage } from '@/lib/events/journal/SQLiteEventJournalHydration';
import { CAMPAIGN_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CampaignBaselineSchemaPack';
import { SOLO_CAMPAIGN_SNAPSHOT_VERSION } from '@/types/campaign/CampaignSync';

// Only the rules-bearing snapshot has a second supported schema.
const supported = CAMPAIGN_BASELINE_SCHEMA_PACK.map(
  ({ eventType, targetSchemaVersion }) =>
    [
      eventType,
      eventType === 'CampaignSnapshotPublished'
        ? SOLO_CAMPAIGN_SNAPSHOT_VERSION
        : targetSchemaVersion,
    ] as const,
);

/** The row, its envelope and the journal can each outlive the other two. */
export function newerCampaign(
  db: Database.Database,
  campaignId: string,
): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM campaigns WHERE id = ? AND (
        schema_version > ? OR
        json_extract(CASE WHEN json_valid(payload) THEN payload END, '$.schemaVersion') > ?
      )`,
    )
    .get(
      campaignId,
      CURRENT_CAMPAIGN_SCHEMA_VERSION,
      CURRENT_CAMPAIGN_SCHEMA_VERSION,
    );
  return row !== undefined || hasNewerStep(db, campaignId);
}

/** Whether the log has a step this version does not know. */
function hasNewerStep(db: Database.Database, campaignId: string): boolean {
  const revisions = db
    .prepare(
      `WITH supported(type, version) AS (VALUES ${supported.map(() => '(?, ?)').join(', ')})
       SELECT stream_revision FROM event_journal_events
       LEFT JOIN supported ON supported.type = event_type
       WHERE stream_type = ? AND stream_id = ? AND branch_id = ?
         AND (supported.type IS NULL OR event_version > supported.version)
       ORDER BY stream_revision`,
    )
    .pluck()
    .all(
      ...supported.flat(),
      CAMPAIGN_STREAM_TYPE,
      campaignId,
      ROOT_EVENT_BRANCH_ID,
    ) as number[];
  // A changed event type alone is damage. A verified step of a newer
  // version must block repair even if a different step or the row is broken.
  return revisions.some((revision) => {
    let verified = false;
    scanSQLiteStreamPage(
      db,
      {
        streamType: CAMPAIGN_STREAM_TYPE,
        streamId: campaignId,
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision: revision - 1,
        limit: 1,
      },
      (_row, _relations, hydrate) => {
        try {
          verified = hydrate().streamRevision === revision;
        } catch {
          // The normal integrity check reports this as history damage.
        }
      },
    );
    return verified;
  });
}
