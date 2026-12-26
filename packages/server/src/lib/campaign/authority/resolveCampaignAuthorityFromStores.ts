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
import {
  hydrateSQLiteEventRow,
  sqliteStreamFingerprint,
  scanSQLiteStreamPage,
} from '@/lib/events/journal/SQLiteEventJournalHydration';

import { SQLiteEventJournal } from '../../events/journal/SQLiteEventJournal';
import {
  CAMPAIGN_STREAM_TYPE,
  JournalCampaignEventStore,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';

/** The marker store's read result, narrowed to what authority needs. */
export type CampaignMarkerRead =
  | { readonly kind: 'ok'; readonly marker: ICampaignCutoverMarker }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'corrupt'; readonly campaignId: string };

export interface IResolveCampaignAuthorityDeps {
  readonly readMarker: (campaignId: string) => CampaignMarkerRead;
  readonly journal: () => IEventJournal<ICampaignJournalEnvelope>;
}

interface ICheckedPrefix {
  readonly revision: number;
  readonly digest: unknown;
  readonly content: string;
}

const checkedPrefixes = new WeakMap<
  Database.Database,
  Map<string, ICheckedPrefix>
>();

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

function streamHead(db: Database.Database, campaignId: string) {
  return db
    .prepare(
      `SELECT stream_revision AS revision, event_digest AS digest
       FROM event_journal_stream_heads
      WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
    )
    .get(CAMPAIGN_STREAM_TYPE, campaignId, ROOT_EVENT_BRANCH_ID) as
    | { readonly revision: number; readonly digest: string }
    | undefined;
}

/**
 * Re-read the entire prefix in the same transaction as the tail and head.
 * Only an exact content match can reuse validation up to the stored digest.
 * A rollback or even a file replacement invisible to SQLite's change counters
 * therefore needs no special invalidation.
 */
function checkStoredLog(
  db: Database.Database,
  campaignId: string,
): ICheckedLog {
  const stream = [
    CAMPAIGN_STREAM_TYPE,
    campaignId,
    ROOT_EVENT_BRANCH_ID,
  ] as const;
  // One transaction: an append by another process between two reads would
  // look like a missing event.
  return db.transaction((): ICheckedLog => {
    const head = streamHead(db, campaignId);
    const prefixes =
      checkedPrefixes.get(db) ?? new Map<string, ICheckedPrefix>();
    const prior = prefixes.get(campaignId);
    const fingerprint = sqliteStreamFingerprint(db, stream);
    const verified =
      prior &&
      head &&
      head.revision >= prior.revision &&
      fingerprint(prior.revision) === prior.content
        ? prior
        : null;
    let revision = verified?.revision ?? 0;
    let digest: unknown = verified?.digest ?? null;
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
          (row, _relations, hydrate) => {
            const step = revision + 1;
            try {
              hydrate();
            } catch {
              throw new DamagedLog(step, false);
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
    if (revision > (verified?.revision ?? 0)) {
      prefixes.set(campaignId, {
        revision,
        digest,
        content: fingerprint(revision),
      });
      checkedPrefixes.set(db, prefixes);
    }
    return { hasStream: revision > 0 };
  })();
}

/**
 * The state the newest undamaged part of a log gives, up to the revision
 * `through`: from its last snapshot, or from the first step, as far as every
 * step after it is whole.
 */
export function readIntactJournal(
  db: Database.Database,
  campaignId: string,
  through = Number.MAX_SAFE_INTEGER,
): {
  readonly state: ICampaignAuthoritativeState;
  readonly incomplete: boolean;
  readonly revision: number;
} {
  const head = streamHead(db, campaignId);
  let usableThrough = 0;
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
      (row, relations, hydrate) => {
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
          // The head stores an independent copy of the final digest. Only
          // recover the payload if the normal journal verifier accepts it.
          if (head?.revision === revision && head.digest !== row.eventDigest) {
            try {
              event = hydrateSQLiteEventRow<ICampaignJournalEnvelope>(
                { ...row, eventDigest: head.digest },
                relations,
              ).payload.campaignEvent;
            } catch {
              // A damaged payload still needs a later intact snapshot.
            }
          }
        }
        if (!event || !follows) part = null;
        if (event?.type === 'CampaignSnapshotPublished') part = [event];
        else if (event) part?.push(event);
        if (part) {
          usable = part;
          usableThrough = revision;
        }
      },
    );
  } while (count === EVENT_JOURNAL_MAX_PAGE_SIZE && last.revision < through);
  const expected =
    through === Number.MAX_SAFE_INTEGER
      ? Math.max(head?.revision ?? 0, last.revision)
      : through;
  return {
    state: replayCampaignEvents(campaignId, usable),
    incomplete: usableThrough < expected,
    revision: usableThrough,
  };
}

export function readIntactJournalState(
  db: Database.Database,
  campaignId: string,
  through?: number,
): ICampaignAuthoritativeState {
  return readIntactJournal(db, campaignId, through).state;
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

function authorityOf(
  read: CampaignMarkerRead,
  log: ICheckedLog,
): CampaignAuthorityMode {
  return resolveCampaignAuthorityMode({
    marker: read.kind === 'ok' ? read.marker : null,
    markerUnreadable: read.kind === 'corrupt',
    journalHasStream: log.hasStream,
    journalDamage: log.damage,
  });
}

/** The same decision on a borrowed SQLite handle, without yielding between check and write. */
export function resolveStoredCampaignAuthority(
  db: Database.Database,
  campaignId: string,
  read: CampaignMarkerRead,
): CampaignAuthorityMode {
  if (read.kind === 'ok' && read.marker.state === 'journal') {
    try {
      return authorityOf(read, checkStoredLog(db, campaignId));
    } catch {
      // An unreadable journal is blocked like a missing stream.
    }
  }
  return authorityOf(read, { hasStream: false });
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
  if (read.kind !== 'ok' || read.marker.state !== 'journal')
    return authorityOf(read, { hasStream: false });
  try {
    const journal = deps.journal();
    if (journal instanceof SQLiteEventJournal)
      return journal.withConnection((db) =>
        resolveStoredCampaignAuthority(db, campaignId, read),
      );
    return authorityOf(read, {
      hasStream:
        (await new JournalCampaignEventStore(journal).highestSequence(
          campaignId,
        )) >= 0,
    });
  } catch {
    return authorityOf(read, { hasStream: false });
  }
}
