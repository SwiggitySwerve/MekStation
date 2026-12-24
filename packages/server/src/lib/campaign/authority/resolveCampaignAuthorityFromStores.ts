/**
 * Server-side composition of per-campaign authority (task 5.7).
 *
 * Reads the durable marker and asks the journal whether this campaign
 * actually has a stream, then hands both to the pure resolver. Kept
 * separate from that resolver so the decision stays testable without a
 * database, and so the ONE place that decides authority cannot acquire a
 * second, subtly different implementation.
 */

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';

import {
  resolveCampaignAuthorityMode,
  type CampaignAuthorityMode,
} from '@/lib/campaign/authority/campaignAuthorityMode';

import type { ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';

import { SQLiteEventJournal } from '../../events/journal/SQLiteEventJournal';
import { openCampaignJournalMark } from '../sync/campaignJournalMarks';
import { readCampaignJournalHead } from '../sync/campaignJournalReads';

/** The marker store's read result, narrowed to what authority needs. */
export type CampaignMarkerRead =
  | { readonly kind: 'ok'; readonly marker: ICampaignCutoverMarker }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'corrupt'; readonly campaignId: string };

export interface IResolveCampaignAuthorityDeps {
  readonly readMarker: (campaignId: string) => CampaignMarkerRead;
  readonly journal: () => IEventJournal<ICampaignJournalEnvelope>;
}

/**
 * Whether the campaign has a stream; throws when an event in it is damaged.
 * On SQLite every event is checked once per connection and later calls check
 * only the events after those (`campaignJournalMarks`); any other journal is
 * read whole.
 */
async function hasReadableStream(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  campaignId: string,
): Promise<boolean> {
  const mark =
    journal instanceof SQLiteEventJournal
      ? journal.withConnection((db) =>
          openCampaignJournalMark(db, campaignId, 'verified'),
        )
      : null;
  // A campaign event's sequence is its revision less one.
  const from = mark?.revision
    ? { revision: mark.revision, sequence: mark.revision - 1 }
    : null;
  const head = await readCampaignJournalHead(journal, campaignId, from);
  if (head !== null && head !== from) mark?.moveTo(head.revision);
  return head !== null && head.sequence >= 0;
}

/**
 * Resolves authority for one campaign against the live stores.
 *
 * The journal is consulted ONLY for a campaign the marker says is on
 * journal authority. Every other state has its answer from the marker
 * alone, and a stream probe for them would be a database read per
 * request that changes nothing.
 */
export async function resolveCampaignAuthorityFromStores(
  deps: IResolveCampaignAuthorityDeps,
  campaignId: string,
): Promise<CampaignAuthorityMode> {
  const read = deps.readMarker(campaignId);
  if (read.kind === 'corrupt') {
    return resolveCampaignAuthorityMode({
      marker: null,
      markerUnreadable: true,
      journalHasStream: false,
    });
  }
  if (read.kind === 'not_found') {
    return resolveCampaignAuthorityMode({
      marker: null,
      journalHasStream: false,
    });
  }
  if (read.marker.state !== 'journal') {
    return resolveCampaignAuthorityMode({
      marker: read.marker,
      journalHasStream: false,
    });
  }

  let journalHasStream = false;
  try {
    journalHasStream = await hasReadableStream(deps.journal(), campaignId);
  } catch {
    // An unreadable journal for a journal-authority campaign is the same
    // situation as a missing one: what must NOT happen is quietly serving
    // the snapshot instead, which the resolver refuses either way.
    journalHasStream = false;
  }
  return resolveCampaignAuthorityMode({
    marker: read.marker,
    journalHasStream,
  });
}
