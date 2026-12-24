/**
 * Borrowed-handle replica durable store (design D6, task 2.3).
 *
 * STRUCTURAL LAW: this adapter reads delivered grant items and writes
 * only `streamType: 'campaign-replica'` / `streamId: campaignId#grantId`.
 * It never opens a source campaign writer and never mutates a grant
 * store. A downstream ingest failure cannot affect the source because
 * this handle only appends replica streams on the consuming device.
 *
 * deliveryEpochId is persisted on every replica envelope (see
 * ICampaignReplicaEnvelope) so lastCursor survives restart without a
 * new SQLite migration: the journal tables already exist. The public
 * committed rules a page carried live in a second `campaign-replica`
 * stream per grant (`campaignReplicaRulesStreamId`), so item rows never
 * change to carry them.
 *
 * Connection status is process-local. Restart defaults to disconnected
 * (reads still work; mutation intents are refused typed, never queued).
 */

import type Database from 'better-sqlite3';

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { CampaignReplicaClock } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignReplicaConnectionStatus } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignReplicaIngestResult } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignReplicaMutationResult } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignReplicaChainVerifyResult } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { ICampaignReplicaEnvelope } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { ICampaignReplicaMutationIntent } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { ICampaignReplicaReadResult } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { IDeliveryCursor } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignReplicaFold } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { CampaignReplicaRulesRecordResult } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { ICampaignReplicaCommittedRules } from '@/lib/campaign/replica/campaignReplicaTypes';
import type {
  IAppendEventBatch,
  IEventJournal,
  IResolvedJournalPrincipal,
  IStoredEvent,
} from '@/lib/events/journal/EventJournalContract';

import { foldCampaignGrantDeliveryItems } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import {
  CAMPAIGN_REPLICA_RULES_EVENT_TYPE,
  campaignReplicaRulesEnvelope,
  campaignReplicaRulesStreamId,
  type ICampaignReplicaRulesEnvelope,
  latestCampaignReplicaRules,
  parseCampaignReplicaRulesEnvelope,
  planCampaignReplicaRulesRecord,
} from '@/lib/campaign/replica/campaignReplicaCommittedRules';
import {
  EMPTY_CAMPAIGN_REPLICA_DURABLE,
  foldReplicaEnvelopes,
  type ICampaignReplicaDurable,
  parseCampaignReplicaEnvelope,
  replicaEnvelopeToDeliveryItem,
} from '@/lib/campaign/replica/campaignReplicaEnvelope';
import { evaluateReplicaMutationIntent } from '@/lib/campaign/replica/campaignReplicaOffline';
import { CAMPAIGN_REPLICA_STREAM_TYPE } from '@/lib/campaign/replica/campaignReplicaTypes';
import { campaignReplicaStreamId } from '@/lib/campaign/replica/campaignReplicaTypes';
import { planCampaignReplicaIngest } from '@/lib/campaign/replica/planCampaignReplicaIngest';
import { verifyCampaignReplicaStoredChain } from '@/lib/campaign/replica/verifyCampaignReplicaChain';
import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
} from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { itemAt } from '@/utils/indexed';

/**
 * Principal recorded on replica ingest commands. authorityType is the
 * replica role so these rows cannot be mistaken for source appends.
 */
function replicaPrincipal(streamId: string): IResolvedJournalPrincipal {
  return {
    actorKind: 'system',
    actorId: 'campaign-replica-ingest',
    authorityType: 'campaign-replica',
    authorityId: streamId,
  };
}

/**
 * Deterministic command and event id for one deliverySequence so a
 * retried ingest of the same sequence does not mint a second identity.
 */
function replicaCommandId(streamId: string, deliverySequence: number): string {
  return `campaign-replica:${streamId}:${deliverySequence}`;
}

export class SQLiteCampaignReplicaStore {
  private readonly journal: IEventJournal<ICampaignReplicaEnvelope>;
  /** The same handle, typed for the grant's committed-rules stream. */
  private readonly rulesJournal: IEventJournal<ICampaignReplicaRulesEnvelope>;
  private connectionStatus: CampaignReplicaConnectionStatus = 'disconnected';
  /**
   * Per replica stream id: the last stored revision this instance read
   * and the stream folded through it. Ingest reads only the rows after it
   * (any writer's, this instance's own appends included), so it is a lower
   * bound never used without that read. Nothing resets it: the stream is
   * append-only, and a new instance starts with a full read.
   */
  private readonly heads = new Map<
    string,
    { readonly revision: number; readonly durable: ICampaignReplicaDurable }
  >();

  /**
   * Binds a borrowed SQLite handle. The adapter does not own the
   * connection lifetime. Clock is required so recordedAt is injected.
   */
  public constructor(
    db: Database.Database,
    private readonly clock: CampaignReplicaClock,
  ) {
    this.journal = new SQLiteEventJournal<ICampaignReplicaEnvelope>(db, clock);
    this.rulesJournal = new SQLiteEventJournal<ICampaignReplicaRulesEnvelope>(
      db,
      clock,
    );
  }

  /**
   * Updates process-local connection posture. Not persisted: a restart
   * is disconnected until the channel (task 3.3/3.5) marks connected.
   */
  public setConnectionStatus(status: CampaignReplicaConnectionStatus): void {
    this.connectionStatus = status;
  }

  /**
   * Current process-local posture. Restarting the store yields
   * disconnected even when a cursor is already stored.
   */
  public getConnectionStatus(): CampaignReplicaConnectionStatus {
    return this.connectionStatus;
  }

  /**
   * Appends received delivery items to the per-grant replica stream.
   * Idempotent by deliverySequence; gap/collision/foreign-epoch fail
   * closed with the task-3.3 reasons and write nothing from this page.
   * Plans against the stored stream folded through its last row, reading
   * only the rows after this instance's kept head.
   */
  public async ingest(
    campaignId: string,
    grantId: string,
    delivery: {
      readonly deliveryEpochId: string;
      readonly items: readonly ICampaignGrantDeliveryItem[];
    },
  ): Promise<CampaignReplicaIngestResult> {
    const streamId = campaignReplicaStreamId(campaignId, grantId);
    const stored = await this.readDurable(streamId);
    const plan = planCampaignReplicaIngest(
      stored,
      delivery.deliveryEpochId,
      delivery.items,
    );
    if (plan.kind !== 'append') {
      return plan;
    }
    for (const item of plan.pending) {
      await this.appendReplicaItem(
        campaignId,
        streamId,
        delivery.deliveryEpochId,
        item,
      );
    }
    return {
      kind: 'applied',
      appended: plan.pending.length,
      lastCursor: plan.lastCursor,
    };
  }

  /**
   * Folds the stored replica stream through applyCampaignEvent (via the
   * shared delivery fold) and returns the resume cursor. Empty streams
   * yield empty authoritative state and a null cursor (join from zero).
   * `fold` is the stream layout's reader; a room-code guest stream passes
   * `foldRoomCodeGuestReplica` so its hydration snapshot keeps its rules.
   * It also receives the latest rules fact that stands for the stored items
   * (`recordCommittedRules`); the default plain fold ignores it.
   */
  public async readReplicaState(
    campaignId: string,
    grantId: string,
    fold: CampaignReplicaFold = foldCampaignGrantDeliveryItems,
  ): Promise<ICampaignReplicaReadResult> {
    const streamId = campaignReplicaStreamId(campaignId, grantId);
    const stored = await this.readEnvelopes(streamId);
    const items = stored.map(replicaEnvelopeToDeliveryItem);
    const last = stored[stored.length - 1];
    if (last === undefined) {
      return {
        state: createEmptyCampaignState(campaignId),
        lastDeliverySequence: 0,
        lastCursor: null,
      };
    }
    const committedRules = latestCampaignReplicaRules(
      await this.readRulesFacts(campaignId, grantId),
      {
        deliveryEpochId: last.deliveryEpochId,
        lastAppliedSequence: last.deliverySequence,
      },
    );
    return {
      state: fold(campaignId, items, committedRules),
      lastDeliverySequence: last.deliverySequence,
      lastCursor: {
        deliveryEpochId: last.deliveryEpochId,
        afterSequence: last.deliverySequence,
      },
    };
  }

  /**
   * Records the public committed rules a delivered page carried at the
   * stored head, in the grant's own rules stream; the item stream is not
   * touched. A fact that does not name the stored head is refused, and one
   * the reader already answers is skipped (`planCampaignReplicaRulesRecord`).
   */
  public async recordCommittedRules(
    campaignId: string,
    grantId: string,
    fact: ICampaignReplicaCommittedRules,
  ): Promise<CampaignReplicaRulesRecordResult> {
    const durable = await this.readDurable(
      campaignReplicaStreamId(campaignId, grantId),
    );
    const facts = await this.readRulesFacts(campaignId, grantId);
    const plan = planCampaignReplicaRulesRecord(
      durable.state,
      latestCampaignReplicaRules(facts, durable.state),
      fact,
    );
    if (plan !== 'append') return { kind: plan };
    const streamId = campaignReplicaRulesStreamId(campaignId, grantId);
    const commandId = `campaign-replica-rules:${streamId}:${facts.length + 1}`;
    const result = await this.rulesJournal.append({
      streamType: CAMPAIGN_REPLICA_STREAM_TYPE,
      streamId,
      expectedBranchId: ROOT_EVENT_BRANCH_ID,
      expectedRevision: facts.length,
      commandId,
      principal: replicaPrincipal(streamId),
      events: [
        {
          eventId: commandId,
          eventType: CAMPAIGN_REPLICA_RULES_EVENT_TYPE,
          eventVersion: 1,
          correlationId: commandId,
          causationEventIds: [],
          occurredAt: this.clock(),
          payload: campaignReplicaRulesEnvelope(fact),
          entityRefs: [
            {
              entityType: 'campaign',
              entityId: campaignId,
              role: 'replica-subject',
            },
          ],
        },
      ],
    });
    if (result.kind !== 'committed') {
      throw new Error(`Replica rules append did not commit (${result.kind})`);
    }
    return { kind: 'recorded' };
  }

  /**
   * Resume cursor persisted in the replica envelopes. Null means this
   * grant has never ingested, so a join should send a null cursor.
   */
  public async lastCursor(
    campaignId: string,
    grantId: string,
  ): Promise<IDeliveryCursor | null> {
    const read = await this.readReplicaState(campaignId, grantId);
    return read.lastCursor;
  }

  /**
   * Mutation-intent gate. Disconnected refuses typed and does not
   * queue. Connected returns `forward` or `failed`; this adapter never
   * writes a source campaign stream either way.
   */
  public submitMutationIntent(
    intent: ICampaignReplicaMutationIntent,
  ): CampaignReplicaMutationResult {
    return evaluateReplicaMutationIntent(this.connectionStatus, intent);
  }

  /**
   * Proves the replica stream's journal digest chain. Payload tampers
   * that fail hydrateEvent surface as thrown integrity errors; a
   * rewritten predecessor surfaces as `chain-break`.
   */
  public async verifyChain(
    campaignId: string,
    grantId: string,
  ): Promise<CampaignReplicaChainVerifyResult> {
    const streamId = campaignReplicaStreamId(campaignId, grantId);
    const events = await this.readStoredEvents(streamId);
    return verifyCampaignReplicaStoredChain(events);
  }

  /**
   * Count of durable replica rows for this grant. Used by ingest tests
   * to prove a duplicate page does not write.
   */
  public async storedEventCount(
    campaignId: string,
    grantId: string,
  ): Promise<number> {
    const streamId = campaignReplicaStreamId(campaignId, grantId);
    const events = await this.readStoredEvents(streamId);
    return events.length;
  }

  /**
   * The stream folded through its last stored row: the kept head plus the
   * rows after its revision, which then becomes the kept head.
   */
  private async readDurable(
    streamId: string,
  ): Promise<ICampaignReplicaDurable> {
    const head = this.heads.get(streamId) ?? {
      revision: 0,
      durable: EMPTY_CAMPAIGN_REPLICA_DURABLE,
    };
    const events = await this.readStoredEvents(streamId, head.revision);
    const last = events.at(-1);
    if (last === undefined) return head.durable;
    const durable = foldReplicaEnvelopes(
      head.durable,
      events.map((stored) => parseCampaignReplicaEnvelope(stored.payload)),
    );
    this.heads.set(streamId, { revision: last.streamRevision, durable });
    return durable;
  }

  /**
   * Pages the replica journal stream from the row after `fromRevision`
   * (default: the whole stream). streamType is pinned to
   * campaign-replica so a caller cannot ask this adapter to read a
   * source campaign stream either.
   */
  private async readStoredEvents(
    streamId: string,
    fromRevision = 0,
  ): Promise<readonly IStoredEvent<ICampaignReplicaEnvelope>[]> {
    const events: IStoredEvent<ICampaignReplicaEnvelope>[] = [];
    let afterRevision = fromRevision;
    for (;;) {
      const page = await this.journal.readStream({
        streamType: CAMPAIGN_REPLICA_STREAM_TYPE,
        streamId,
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision,
        limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
      });
      for (const stored of page) {
        parseCampaignReplicaEnvelope(stored.payload);
        events.push(stored);
      }
      if (page.length < EVENT_JOURNAL_MAX_PAGE_SIZE) return events;
      afterRevision = itemAt(page, page.length - 1).streamRevision;
    }
  }

  /** Every stored rules fact of one grant, in append order. */
  private async readRulesFacts(
    campaignId: string,
    grantId: string,
  ): Promise<readonly ICampaignReplicaCommittedRules[]> {
    const streamId = campaignReplicaRulesStreamId(campaignId, grantId);
    const facts: ICampaignReplicaCommittedRules[] = [];
    let afterRevision = 0;
    for (;;) {
      const page = await this.rulesJournal.readStream({
        streamType: CAMPAIGN_REPLICA_STREAM_TYPE,
        streamId,
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision,
        limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
      });
      for (const stored of page) {
        facts.push(parseCampaignReplicaRulesEnvelope(stored.payload));
      }
      if (page.length < EVENT_JOURNAL_MAX_PAGE_SIZE) return facts;
      afterRevision = itemAt(page, page.length - 1).streamRevision;
    }
  }

  /**
   * Hydrates replica envelopes in delivery order.
   */
  private async readEnvelopes(
    streamId: string,
  ): Promise<readonly ICampaignReplicaEnvelope[]> {
    const events = await this.readStoredEvents(streamId);
    return events.map(function (stored) {
      return parseCampaignReplicaEnvelope(stored.payload);
    });
  }

  /**
   * Appends one delivery item to the replica stream and only the
   * replica stream. expectedRevision is deliverySequence - 1 so
   * sequence N lives at journal revision N.
   */
  private async appendReplicaItem(
    campaignId: string,
    streamId: string,
    deliveryEpochId: string,
    item: ICampaignGrantDeliveryItem,
  ): Promise<void> {
    const commandId = replicaCommandId(streamId, item.deliverySequence);
    const envelope: ICampaignReplicaEnvelope = {
      deliveryEpochId,
      deliverySequence: item.deliverySequence,
      event: item.event,
    };
    const batch: IAppendEventBatch<ICampaignReplicaEnvelope> = {
      streamType: CAMPAIGN_REPLICA_STREAM_TYPE,
      streamId,
      expectedBranchId: ROOT_EVENT_BRANCH_ID,
      expectedRevision: item.deliverySequence - 1,
      commandId,
      principal: replicaPrincipal(streamId),
      events: [
        {
          eventId: commandId,
          eventType: item.event.type,
          eventVersion: 1,
          correlationId: commandId,
          causationEventIds: [],
          occurredAt: item.event.ts,
          payload: envelope,
          entityRefs: [
            {
              entityType: 'campaign',
              entityId: campaignId,
              role: 'replica-subject',
            },
          ],
        },
      ],
    };
    const result = await this.journal.append(batch);
    if (result.kind !== 'committed') {
      throw new Error(`Replica ingest append did not commit (${result.kind})`);
    }
  }
}
