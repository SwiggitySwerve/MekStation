/**
 * The committed campaign facts the Activity Log is made of.
 *
 * Every save of the host stores the whole campaign as a
 * `CampaignSnapshotPublished`, so most of a long journal is snapshots. A
 * snapshot adds no line; it only replaces the state the later lines are read
 * with. One that another snapshot follows at once therefore changes nothing,
 * and its row is not read, parsed or re-hashed here.
 *
 * WHO MAY SEE WHAT STAYS THE SAME only because both snapshots have the same
 * scope and author. `campaignViewerVisibleEvents` decides by those two and by
 * what was withheld before, so each viewer is shown both or neither, and what
 * they may see afterwards does not depend on the first. A snapshot with
 * another scope or author than the next one is always read.
 *
 * Damage to a row that is read refuses the log, as `readCampaignJournalEvents`
 * does. Damage to a skipped row does not show here, where it could change no
 * line; `resolveCampaignAuthorityFromStores` finds it before the next save.
 */

import type Database from 'better-sqlite3';

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import {
  CAMPAIGN_STREAM_TYPE,
  envelopeOf,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import {
  hydrateSQLiteEventRows,
  SQLITE_EVENT_JOURNAL_EVENT_COLUMNS,
  type SQLiteEventRow,
} from '@/lib/events/journal/SQLiteEventJournalHydration';

/** `audience` is NULL for every row that is not a snapshot. */
const ACTIVITY_ROWS_SQL = `
  WITH stream AS (
    SELECT event_id, stream_revision,
      CASE WHEN event_type = 'CampaignSnapshotPublished'
            AND json_extract(payload_json, '$.campaignEvent.type') = event_type
        THEN json_extract(payload_json, '$.campaignEvent.scope',
                          '$.campaignEvent.authorPlayerId')
      END AS audience
    FROM event_journal_events
    WHERE stream_type = ? AND stream_id = ? AND branch_id = ?
  ), paired AS (
    SELECT event_id, audience,
      LEAD(audience) OVER (ORDER BY stream_revision) AS next_audience
    FROM stream
  )
  SELECT ${SQLITE_EVENT_JOURNAL_EVENT_COLUMNS} FROM event_journal_events
  WHERE event_id IN (
    SELECT event_id FROM paired
    WHERE audience IS NULL OR audience IS NOT next_audience
  )
  ORDER BY stream_revision`;

/**
 * The campaign's events in order, without the snapshots described above. For
 * `projectCampaignActivityForViewer` only: other readers need every event.
 */
export function readCampaignActivityEvents(
  db: Database.Database,
  campaignId: string,
): readonly ICampaignEvent[] {
  const rows = db
    .prepare(ACTIVITY_ROWS_SQL)
    .all(
      CAMPAIGN_STREAM_TYPE,
      campaignId,
      ROOT_EVENT_BRANCH_ID,
    ) as SQLiteEventRow[];
  return hydrateSQLiteEventRows<ICampaignJournalEnvelope>(db, rows).map(
    envelopeOf,
  );
}
