/**
 * How far into a campaign's journal a reader has already got, remembered per
 * open database connection, so a save does not read the whole journal again.
 *
 * A mark is one event: its revision and its digest. It is used only while
 *
 * - `data_version` is unchanged: no other connection or process committed to
 *   the file, and nothing was restored into it;
 * - `schema_version` is unchanged: the triggers that refuse an UPDATE or
 *   DELETE of an event were not dropped, so this connection cannot have
 *   changed one either;
 * - that revision still holds that digest: an append that was rolled back
 *   leaves another event there, or none.
 *
 * Otherwise the reader starts from the first event. A new connection, so a
 * restarted server or a replaced file, has no marks. Damage to the file that
 * no SQLite connection wrote is not seen until then.
 */

import type Database from 'better-sqlite3';

import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';

/** `verified`: every event up to here passed its digest check. `replayed`:
 * every event up to here was applied, and this one is a snapshot. */
type CampaignJournalMarkUse = 'verified' | 'replayed';

interface ICampaignJournalMark {
  readonly versions: string;
  readonly revision: number;
  readonly digest: string;
}

const marksByConnection = new WeakMap<
  Database.Database,
  Map<string, ICampaignJournalMark>
>();

function digestAt(
  db: Database.Database,
  campaignId: string,
  revision: number,
): string | undefined {
  return db
    .prepare(
      `SELECT event_digest FROM event_journal_events
        WHERE stream_type = 'campaign' AND stream_id = ? AND branch_id = ?
          AND stream_revision = ?`,
    )
    .pluck()
    .get(campaignId, ROOT_EVENT_BRANCH_ID, revision) as string | undefined;
}

/**
 * The marked revision, or 0 when there is no usable mark. Open it before
 * reading: `moveTo` stores the versions seen here, so a write that lands
 * during the read makes the next reader start over.
 */
export function openCampaignJournalMark(
  db: Database.Database,
  campaignId: string,
  use: CampaignJournalMarkUse,
): {
  readonly revision: number;
  readonly moveTo: (revision: number) => void;
} {
  const marks = marksByConnection.get(db) ?? new Map();
  marksByConnection.set(db, marks);
  const key = `${use}:${campaignId}`;
  const versions = ['data_version', 'schema_version']
    .map((name) => db.pragma(name, { simple: true }))
    .join(':');
  const mark: ICampaignJournalMark | undefined = marks.get(key);
  const usable =
    mark !== undefined &&
    mark.versions === versions &&
    digestAt(db, campaignId, mark.revision) === mark.digest;
  return {
    revision: usable ? mark.revision : 0,
    moveTo: (revision) => {
      const digest = digestAt(db, campaignId, revision);
      if (digest !== undefined) marks.set(key, { versions, revision, digest });
    },
  };
}
