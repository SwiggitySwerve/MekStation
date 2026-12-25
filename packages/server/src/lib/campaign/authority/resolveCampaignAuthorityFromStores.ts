/**
 * Server-side composition of per-campaign authority (task 5.7).
 *
 * Reads the durable marker and asks the journal whether this campaign
 * actually has a stream, then hands both to the pure resolver. Kept
 * separate from that resolver so the decision stays testable without a
 * database, and so the ONE place that decides authority cannot acquire a
 * second, subtly different implementation.
 */

import type Database from 'better-sqlite3';

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';

import {
  resolveCampaignAuthorityMode,
  type CampaignAuthorityMode,
} from '@/lib/campaign/authority/campaignAuthorityMode';
import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
  type IEventJournal,
  type IStoredEvent,
} from '@/lib/events/journal/EventJournalContract';
import { scanSQLiteStreamPage } from '@/lib/events/journal/SQLiteEventJournalHydration';

import { SQLiteEventJournal } from '../../events/journal/SQLiteEventJournal';
import {
  CAMPAIGN_STREAM_TYPE,
  envelopeOf,
  JournalCampaignEventStore,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { hashSoloJournalRowTuple } from './soloJournalProofCache';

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
 * Fingerprints of the stored events that passed the journal's check in this
 * process: every column and relation the check reads. The check depends on
 * nothing else, so an event with a known fingerprint would pass again. Kept
 * until the process ends, one short key per event.
 */
const intactEvents = new Set<string>();

/**
 * The sequence of the campaign's last event, or -1 when it has none. Reads
 * every stored event on every call and throws when one is damaged, like
 * `JournalCampaignEventStore.highestSequence`, but parses and re-hashes only
 * the events whose stored content has not passed before.
 */
function checkedHighestSequence(
  db: Database.Database,
  campaignId: string,
): number {
  let last: (() => IStoredEvent<ICampaignJournalEnvelope>) | undefined;
  let afterRevision = 0;
  let count: number;
  do {
    count = scanSQLiteStreamPage<ICampaignJournalEnvelope>(
      db,
      {
        streamType: CAMPAIGN_STREAM_TYPE,
        streamId: campaignId,
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision,
        limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
      },
      (row, relations, hydrate) => {
        const content = hashSoloJournalRowTuple(row, relations, 'intact');
        if (!intactEvents.has(content)) {
          hydrate();
          intactEvents.add(content);
        }
        afterRevision = row.streamRevision as number;
        last = hydrate;
      },
    );
  } while (count === EVENT_JOURNAL_MAX_PAGE_SIZE);
  return last === undefined ? -1 : envelopeOf(last()).sequence;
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
    const journal = deps.journal();
    const sequence =
      journal instanceof SQLiteEventJournal
        ? journal.withConnection((db) => checkedHighestSequence(db, campaignId))
        : await new JournalCampaignEventStore(journal).highestSequence(
            campaignId,
          );
    journalHasStream = sequence >= 0;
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
