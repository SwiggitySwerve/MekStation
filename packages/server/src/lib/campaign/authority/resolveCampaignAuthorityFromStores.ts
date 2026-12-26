/**
 * Server-side composition of per-campaign authority.
 *
 * Reads the durable marker and asks the journal whether this campaign
 * actually has a stream, then hands both to the pure resolver. Kept
 * separate from that resolver so the decision stays testable without a
 * database, and so the ONE place that decides authority cannot acquire a
 * second, subtly different implementation.
 */

import type Database from 'better-sqlite3';

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import {
  resolveCampaignAuthorityMode,
  type CampaignAuthorityMode,
} from '@/lib/campaign/authority/campaignAuthorityMode';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
  type IEventJournal,
} from '@/lib/events/journal/EventJournalContract';
import { scanSQLiteStreamPage } from '@/lib/events/journal/SQLiteEventJournalHydration';

import { SQLiteEventJournal } from '../../events/journal/SQLiteEventJournal';
import {
  CAMPAIGN_STREAM_TYPE,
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

/** What a stored log is, and for a damaged one what is wrong with it. */
interface ICheckedLog {
  readonly hasStream: boolean;
  readonly damage?: string;
}

/** Thrown at the first event that is not the one the log should hold there. */
class DamagedLog extends Error {
  constructor(
    readonly step: number,
    readonly isMissing: boolean,
  ) {
    super('damaged campaign log');
  }
}

/**
 * Checks the campaign's stored log. Every stored event is read on every call,
 * but only those whose stored content has not passed before are parsed and
 * hashed again. The events must also follow each other without a gap, each
 * naming the digest of the one before, up to the recorded head: that finds an
 * event that was deleted, or moved out of the log.
 */
function checkStoredLog(
  db: Database.Database,
  campaignId: string,
): ICheckedLog {
  const stream = [CAMPAIGN_STREAM_TYPE, campaignId, ROOT_EVENT_BRANCH_ID];
  const readHead = db.prepare(
    `SELECT stream_revision AS revision, event_digest AS digest
       FROM event_journal_stream_heads
      WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
  );
  // One transaction: an append by another process between two reads would
  // look like a missing event.
  return db.transaction((): ICheckedLog => {
    const head = readHead.get(...stream) as
      | { readonly revision: number; readonly digest: string }
      | undefined;
    let revision = 0;
    let digest: unknown = null;
    try {
      let count: number;
      do {
        count = scanSQLiteStreamPage<ICampaignJournalEnvelope>(
          db,
          {
            streamType: CAMPAIGN_STREAM_TYPE,
            streamId: campaignId,
            branchId: ROOT_EVENT_BRANCH_ID,
            afterRevision: revision,
            limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
          },
          (row, relations, hydrate) => {
            const step = revision + 1;
            const content = hashSoloJournalRowTuple(row, relations, 'intact');
            if (!intactEvents.has(content)) {
              try {
                hydrate();
              } catch {
                throw new DamagedLog(step, false);
              }
              intactEvents.add(content);
            }
            if (row.streamRevision !== step) throw new DamagedLog(step, true);
            if (row.previousStreamEventDigest !== digest)
              throw new DamagedLog(step, false);
            revision = step;
            digest = row.eventDigest;
          },
        );
      } while (count === EVENT_JOURNAL_MAX_PAGE_SIZE);
      if (head && head.revision > revision)
        throw new DamagedLog(revision + 1, true);
      if (
        revision > 0 &&
        (head?.revision !== revision || head.digest !== digest)
      )
        throw new DamagedLog(revision, false);
    } catch (error) {
      if (!(error instanceof DamagedLog)) throw error;
      const { stored, last } = db
        .prepare(
          `SELECT COUNT(*) AS stored, MAX(stream_revision) AS last
             FROM event_journal_events
            WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
        )
        .get(...stream) as { stored: number; last: number | null };
      return {
        hasStream: true,
        damage: damageSentence(error, stored, head?.revision ?? last ?? 0),
      };
    }
    return { hasStream: revision > 0 };
  })();
}

/**
 * The state the newest undamaged part of a log gives, up to the revision
 * `through`: from its last snapshot, or from the first step, as far as every
 * step after it is whole.
 */
export function readIntactJournalState(
  db: Database.Database,
  campaignId: string,
  through = Number.MAX_SAFE_INTEGER,
): ICampaignAuthoritativeState {
  let usable: ICampaignEvent[] = [];
  let part: ICampaignEvent[] | null = [];
  let last = { revision: 0, digest: null as unknown };
  let count: number;
  do {
    count = scanSQLiteStreamPage<ICampaignJournalEnvelope>(
      db,
      {
        streamType: CAMPAIGN_STREAM_TYPE,
        streamId: campaignId,
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision: last.revision,
        limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
      },
      (row, _relations, hydrate) => {
        const revision = Number(row.streamRevision);
        const follows =
          revision === last.revision + 1 &&
          row.previousStreamEventDigest === last.digest;
        last = { revision, digest: row.eventDigest };
        if (revision > through) return;
        let event: ICampaignEvent | null = null;
        try {
          event = hydrate().payload.campaignEvent;
        } catch {
          // What follows needs a snapshot to start from.
        }
        if (!event || !follows) part = null;
        if (event?.type === 'CampaignSnapshotPublished') part = [event];
        else if (event) part?.push(event);
        if (part) usable = part;
      },
    );
  } while (count === EVENT_JOURNAL_MAX_PAGE_SIZE && last.revision < through);
  return replayCampaignEvents(campaignId, usable);
}

/** What is wrong with a log of `total` steps that still has `stored`. */
function damageSentence(
  { step, isMissing }: DamagedLog,
  stored: number,
  total: number,
): string {
  if (!isMissing)
    return `Step ${step} of the ${total} in this campaign's history was changed after it was saved.`;
  const missing = Math.max(1, total - stored);
  return missing === 1
    ? `Step ${step} of the ${total} in this campaign's history is missing.`
    : `${missing} of the ${total} steps in this campaign's history are missing, the first is step ${step}.`;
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

  let log: ICheckedLog = { hasStream: false };
  try {
    const journal = deps.journal();
    log =
      journal instanceof SQLiteEventJournal
        ? journal.withConnection((db) => checkStoredLog(db, campaignId))
        : {
            hasStream:
              (await new JournalCampaignEventStore(journal).highestSequence(
                campaignId,
              )) >= 0,
          };
  } catch {
    // An unreadable journal for a journal-authority campaign is the same
    // situation as a missing one: what must NOT happen is quietly serving
    // the snapshot instead, which the resolver refuses either way.
  }
  return resolveCampaignAuthorityMode({
    marker: read.marker,
    journalHasStream: log.hasStream,
    journalDamage: log.damage,
  });
}
