/**
 * Read-only IEventJournal over a CampaignMatchHost event log.
 *
 * The grant projector reads IEventJournal, while a host serves its ledger
 * through ICampaignEventStore whatever backs it, so the room-code guest
 * path adapts that log into stored envelopes without dual-writing the
 * source journal. Append is refused: this adapter is a projection source,
 * never a second writer.
 */

import { sha256 } from 'js-sha256';

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import {
  CURRENT_EVENT_CANONICALIZER_VERSION,
  ROOT_EVENT_BRANCH_ID,
  type IAppendEventBatch,
  type ICommandReceipt,
  type ICommittedReadPage,
  type IEventJournal,
  type IJournalHighWater,
  type IReadCommittedQuery,
  type IReadEntityHistoryQuery,
  type IReadEventHistoryQuery,
  type IReadStreamQuery,
  type IStoredEvent,
} from '@/lib/events/journal/EventJournalContract';

import {
  CAMPAIGN_STREAM_TYPE,
  type ICampaignJournalEnvelope,
} from './JournalCampaignEventStore';

/**
 * Reader bound to one campaign's host log: its events from `fromSequence` on,
 * in order, at most `limit` of them when one is given.
 */
export type HostCampaignEventReader = (
  fromSequence: number,
  limit?: number,
) => Promise<readonly ICampaignEvent[]>;

const READ_ONLY_MESSAGE =
  'Host campaign event journal is a projection source and refuses append';

/**
 * Builds a read-only journal that pages the host event log as a
 * `campaign` stream so projectCampaignStreamForGrant can run unchanged.
 */
export function createHostCampaignEventJournal(
  campaignId: string,
  readEvents: HostCampaignEventReader,
): IEventJournal<ICampaignJournalEnvelope> {
  return new HostCampaignEventJournal(campaignId, readEvents);
}

class HostCampaignEventJournal implements IEventJournal<ICampaignJournalEnvelope> {
  /**
   * Pins the campaign id so a caller cannot ask this adapter to page
   * a different stream than the host it was bound to.
   */
  public constructor(
    private readonly campaignId: string,
    private readonly readEvents: HostCampaignEventReader,
  ) {}

  /** Always refuses: this adapter only reads the host log. */
  public async append(
    _input: IAppendEventBatch<ICampaignJournalEnvelope>,
  ): Promise<never> {
    throw new Error(READ_ONLY_MESSAGE);
  }

  /**
   * Pages host-log events as stored journal rows. streamRevision is
   * sequence + 1 so sequence 0 (genesis) occupies revision 1, matching
   * JournalCampaignEventStore. Identities are digests of the campaign
   * event alone, not the digests the stored journal gives the same events,
   * so numbers assigned to them must never be stored. Only the
   * page's events from sequence afterRevision on (the rows after that
   * revision) are read from the host log. A page the filters leave short
   * would read as the end of the log, so it is filled from the rest.
   */
  public async readStream(
    query: IReadStreamQuery,
  ): Promise<readonly IStoredEvent<ICampaignJournalEnvelope>[]> {
    if (query.streamType !== CAMPAIGN_STREAM_TYPE) return [];
    if (query.streamId !== this.campaignId) return [];
    if (query.branchId !== ROOT_EVENT_BRANCH_ID) return [];
    const inPage = (event: ICampaignEvent): boolean =>
      event.campaignId === query.streamId &&
      event.sequence >= query.afterRevision;
    const read = await this.readEvents(query.afterRevision, query.limit);
    let events = read.filter(inPage);
    if (events.length < query.limit && read.length >= query.limit) {
      events = (await this.readEvents(query.afterRevision)).filter(inPage);
    }
    return events.slice(0, query.limit).map(toStoredHostEvent);
  }

  /** Entity history is unused by grant projection; empty keeps the contract. */
  public async readEntityHistory(
    _query: IReadEntityHistoryQuery,
  ): Promise<readonly IStoredEvent<ICampaignJournalEnvelope>[]> {
    return [];
  }

  /** Event history is unused by grant projection; empty keeps the contract. */
  public async readEventHistory(
    _query: IReadEventHistoryQuery,
  ): Promise<readonly IStoredEvent<ICampaignJournalEnvelope>[]> {
    return [];
  }

  /** High-water is unused by grant projection. */
  public async captureHighWater(): Promise<IJournalHighWater> {
    return { commitPosition: 0 };
  }

  /** Committed-position reads are unused by grant projection. */
  public async readCommitted(
    _query: IReadCommittedQuery,
  ): Promise<ICommittedReadPage<ICampaignJournalEnvelope>> {
    return {
      events: [],
      nextAfterCommitPosition: 0,
      exhausted: true,
    };
  }

  /** Command receipts are unused by grant projection. */
  public async getCommandReceipt(
    _commandId: string,
  ): Promise<ICommandReceipt | null> {
    return null;
  }
}

/**
 * Wraps one host-log event as a stored journal envelope. The digest is
 * over the campaign event bytes so the delivery epoch can assign a
 * stable per-grant sequence without a durable source journal row.
 */
function toStoredHostEvent(
  event: ICampaignEvent,
): IStoredEvent<ICampaignJournalEnvelope> {
  const streamRevision = event.sequence + 1;
  const eventId = `host-log:${event.campaignId}:${event.sequence}`;
  const payload: ICampaignJournalEnvelope = {
    campaignEvent: event,
    expectedPostStateDigest: null,
    intentFingerprint: null,
  };
  return {
    eventId,
    eventType: event.type,
    eventVersion: 1,
    correlationId: eventId,
    causationEventIds: [],
    occurredAt: event.ts,
    payload,
    entityRefs: [],
    actorKind: 'human',
    actorId: event.authorPlayerId,
    authorityType: 'campaign-source',
    authorityId: event.campaignId,
    streamType: CAMPAIGN_STREAM_TYPE,
    streamId: event.campaignId,
    branchId: ROOT_EVENT_BRANCH_ID,
    streamRevision,
    commitPosition: streamRevision,
    commandId: eventId,
    commandIndex: 0,
    recordedAt: event.ts,
    canonicalizerVersion: CURRENT_EVENT_CANONICALIZER_VERSION,
    previousStreamEventDigest: null,
    eventDigest: sha256(canonicalizeJsonV1(payload)),
  };
}
