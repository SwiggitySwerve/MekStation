/**
 * Journal-backed campaign event store.
 *
 * Adapts the shared hash-chained event journal (`IEventJournal`) to the
 * `ICampaignEventStore` contract the campaign host already consumes, and
 * adds the atomic command-batch surface D10 requires: one campaign command's
 * whole event batch plus its expected post-state digest commit in a single
 * journal append (all-or-nothing at an expected revision), so funds /
 * roster / personnel changes can never partially apply, and a divergent
 * applied digest is detectable before any fan-out.
 *
 * Mapping: `streamType 'campaign'`, `streamId <campaignId>`, root branch;
 * `ICampaignEvent.sequence` N lives at journal `streamRevision` N + 1, so
 * an append of sequence N carries `expectedRevision` N and a sequence
 * collision surfaces as the journal's typed revision conflict. That
 * equation is the default. An explicit `expectedRevision` overrides it
 * so a batch can land on a branch whose head is not the campaign
 * sequence.
 */

import type Database from 'better-sqlite3';

import type { ICampaignSourcePrivateEnvelope } from '@/lib/campaign/authority/campaignSourcePrivateEnvelope';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import type {
  ICampaignSessionParticipantPort,
  IEventHistoryBranchPort,
  IParticipantDeliveryCursorPort,
} from '@/lib/events/storeCapabilityPorts';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import {
  CAMPAIGN_STREAM_TYPE,
  resolveCampaignBranchId,
} from '@/lib/campaign/sync/campaignBranchRule';
import { campaignEventEntityRefs } from '@/lib/campaign/sync/campaignEventEntityRefs';
import {
  CAMPAIGN_APPEND_CONTROLS_UNSUPPORTED,
  type CampaignCombatOutcomeInboxResult,
  type ICampaignAppendControls,
  type ICampaignAppendRefusal,
  type ICampaignCommandBatchInput,
  type ICampaignCommandReceipt,
  type ICampaignCommittedBatch,
  type ICampaignEventStore,
} from '@/lib/campaign/sync/ICampaignEventStore';
import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
  type IAppendEventBatch,
  type ICommandReceipt,
  type IEventJournal,
  type IEventToAppend,
  type IResolvedJournalPrincipal,
  type IStoredEvent,
} from '@/lib/events/journal/EventJournalContract';
import {
  rejectPreparedThenable,
  SQLiteEventJournalWriter,
} from '@/lib/events/journal/SQLiteEventJournalWriter';
import { SOLO_CAMPAIGN_SNAPSHOT_VERSION } from '@/types/campaign/CampaignSync';

import type { JournalCapabilityPortsBinder } from './journalCapabilityPorts';

import { appendCampaignCombatOutcomeBatch } from './campaignCombatOutcomeInbox';
import {
  readCampaignJournalEvents,
  readCampaignJournalHead,
  type ICampaignJournalHead,
} from './campaignJournalReads';

/**
 * Cutover flag, on in production with no override: the campaign
 * routes read it through `isCampaignJournalAuthorityEnabled`, so every
 * create and adoption appends its genesis and journal-native marker.
 * Explicit test/dev adapters remain available either way.
 */
export const CAMPAIGN_JOURNAL_AUTHORITY_ENABLED = true;

/**
 * The durable journal envelope for one campaign event. The expected
 * post-state digest travels inside the canonical payload of its command's
 * FINAL event and of a snapshot ahead of it (null elsewhere), so the digest commits atomically with the
 * batch and is protected by the journal's own event digest chain.
 */
export interface ICampaignJournalEnvelope {
  readonly campaignEvent: ICampaignEvent;
  readonly expectedPostStateDigest: string | null;
  /** Stable identity of the client intent that produced this command. */
  readonly intentFingerprint: string | null;
  /**
   * Journal-private source facts -- a SIBLING of
   * `campaignEvent`, so `envelopeOf` cannot carry it to any wire read path.
   * OPTIONAL and conditionally constructed: a row with no admitted private
   * payload omits the key entirely, which is what keeps legacy canonical
   * bytes and digests unchanged. Never `{}` and never an enumerable
   * `undefined`.
   */
  readonly sourcePrivate?: ICampaignSourcePrivateEnvelope;
}

export type CampaignBatchAppendFailure =
  | {
      readonly kind: 'sequence-conflict';
      readonly expectedNextSequence: number;
      readonly actualNextSequence: number;
    }
  | {
      readonly kind: 'command-identity-conflict';
      readonly commandId: string;
    }
  | { readonly kind: 'integrity-conflict' };

export type CampaignBatchAppendResult =
  | {
      readonly kind: 'committed';
      readonly receipt: ICommandReceipt & ICampaignCommandReceipt;
      readonly expectedPostStateDigest: string | null;
      /** The SQLite journal held this very batch: nothing was written, no hook ran. */
      readonly recordedBefore?: true;
      /** The P2CG1B commit notification threw; the batch is durable regardless. */
      readonly notificationError?: { readonly error: unknown };
    }
  | {
      readonly kind: 'duplicate-command';
      readonly receipt: ICampaignCommandReceipt;
    }
  | CampaignBatchAppendFailure;

function campaignPrincipal(
  campaignId: string,
  authorPlayerId: string,
): IResolvedJournalPrincipal {
  return {
    actorKind: 'human',
    actorId: authorPlayerId,
    authorityType: 'campaign-source',
    authorityId: campaignId,
  };
}

function toAppendEvent(
  campaignId: string,
  commandId: string,
  commandIndex: number,
  event: ICampaignEvent,
  expectedPostStateDigest: string | null,
  intentFingerprint: string | null,
  sourcePrivate: ICampaignSourcePrivateEnvelope | null,
): IEventToAppend<ICampaignJournalEnvelope> {
  const base = {
    campaignEvent: event,
    expectedPostStateDigest,
    intentFingerprint,
  };
  return {
    // Deterministic per (command, index): a retried command re-derives the
    // same ids (retry identity rides the journal's command-identity check,
    // which fires before the global event-id uniqueness guard), while a
    // RACING different command derives different ids and reaches the
    // typed expected-revision conflict instead of an id-uniqueness throw.
    eventId: `${commandId}:${commandIndex}`,
    eventType: event.type,
    eventVersion:
      event.type === 'CampaignSnapshotPublished' &&
      event.payload.state.houseRules !== undefined
        ? SOLO_CAMPAIGN_SNAPSHOT_VERSION
        : 1,
    correlationId: commandId,
    causationEventIds: [],
    occurredAt: event.ts,
    // Conditional absence: the key is added only when a private payload
    // exists, so a legacy-shaped row canonicalizes to exactly the bytes it
    // always did (the canonicalizer hashes the enumerable own keys).
    payload: sourcePrivate === null ? base : { ...base, sourcePrivate },
    // Task 5.3: the full durable identity chain (campaign, campaign-unit,
    // canonical/saved source, pilot, contract, session) per event type.
    entityRefs: campaignEventEntityRefs(campaignId, event),
  };
}

export function envelopeOf(
  stored: IStoredEvent<ICampaignJournalEnvelope>,
): ICampaignEvent {
  return stored.payload.campaignEvent;
}

export function toJournalBatch(input: {
  readonly campaignId: string;
  /** Genesis unless a caller resolved a branch. */
  readonly branchId?: string;
  readonly commandId: string;
  readonly events: readonly ICampaignEvent[];
  readonly expectedPostStateDigest: string | null;
  readonly intentFingerprint?: string | null;
  /**
   * Journal-private source facts for this command. Rides the
   * TERMINAL event, exactly like `expectedPostStateDigest`, so it commits
   * atomically with the batch. Absent leaves every payload byte-identical.
   */
  readonly sourcePrivate?: ICampaignSourcePrivateEnvelope | null;
  readonly principal?: IResolvedJournalPrincipal;
  /**
   * The journal revision the batch must land on. Absent, the first
   * event's sequence is used - today's value, so every existing caller
   * is byte-identical.
   */
  readonly expectedRevision?: number;
}): IAppendEventBatch<ICampaignJournalEnvelope> {
  const [first] = input.events;
  if (!first) {
    throw new Error('A campaign command batch must contain at least one event');
  }
  input.events.forEach((event, index) => {
    if (event.sequence !== first.sequence + index) {
      throw new Error('Campaign command batch sequences must be contiguous');
    }
  });
  return {
    streamType: CAMPAIGN_STREAM_TYPE,
    streamId: input.campaignId,
    expectedBranchId: input.branchId ?? ROOT_EVENT_BRANCH_ID,
    expectedRevision: input.expectedRevision ?? first.sequence,
    commandId: input.commandId,
    events: input.events.map((event, index) =>
      toAppendEvent(
        input.campaignId,
        input.commandId,
        index,
        event,
        // A reader accepts a snapshot only with its digest. What follows one
        // in its own batch leaves the state as the snapshot has it.
        index === input.events.length - 1 ||
          event.type === 'CampaignSnapshotPublished'
          ? input.expectedPostStateDigest
          : null,
        input.intentFingerprint ?? null,
        index === input.events.length - 1
          ? (input.sourcePrivate ?? null)
          : null,
      ),
    ),
    principal:
      input.principal ??
      campaignPrincipal(input.campaignId, first.authorPlayerId),
  };
}

/**
 * Runs on a SQLite journal writer's handle inside a campaign command's or
 * combat outcome's append transaction, after the batch committed; a throw
 * rolls the append back. Server sites pass the saved-record rewrite. A campaign
 * command's call also hands it the committed batch: its events and, for an
 * ApplyGmIntervention, the intervention id, or for a journey its destination; a
 * combat outcome's call hands it none.
 */
export type CampaignCommandCommitHook = (
  db: Database.Database,
  campaignId: string,
  batch?: {
    readonly events: readonly ICampaignEvent[];
    readonly gmInterventionId?: string;
    readonly travelToSystemId?: string;
  },
) => void;

export type CampaignCommandGuard = (
  db: Database.Database,
  campaignId: string,
) => boolean;

/** The append below with no operation controls; its result cannot be a refusal. */
export async function appendCampaignCommandBatch(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  input: Parameters<typeof appendControlledCampaignBatch>[1],
  afterCommit?: CampaignCommandCommitHook,
  canWrite?: CampaignCommandGuard,
): Promise<CampaignBatchAppendResult> {
  const result = await appendControlledCampaignBatch(
    journal,
    input,
    afterCommit,
    {},
    canWrite,
  );
  if (result.kind === 'refused') {
    throw new Error('Only a supplied append control can refuse a batch');
  }
  return result;
}

/**
 * Append one campaign command's WHOLE event batch atomically at the
 * expected head. The first event's `sequence` must equal the current
 * next-sequence; the journal's revision guard turns a lost race into a
 * typed `sequence-conflict` with nothing applied (all-or-nothing). With a
 * SQLite writer the append runs in the writer's extension, and
 * `afterCommit` runs on its handle in the same transaction,
 * handed the batch's events and `gmInterventionId` (which the journal batch
 * never carries), when the batch committed and its command id had no
 * recorded batch before
 * (the writer answers a recorded id with that batch, which must not run the
 * hook twice, and is marked `recordedBefore`); any other journal appends as
 * before.
 * P2CG1B controls ride that transaction: `guard` runs before an unrecorded
 * id is written; `onCommitted` fires from the writer after its COMMIT, a
 * throw reported, not raised. A non-SQLite journal refuses controls.
 */
/** A failing not-committed signal never replaces the append's own outcome. */
function signalNotCommitted(onNotCommitted: (() => void) | undefined): void {
  try {
    onNotCommitted?.();
  } catch {
    // The caller's own late safety net (a reservation microtask) remains.
  }
}

export async function appendControlledCampaignBatch(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  input: {
    readonly campaignId: string;
    readonly commandId: string;
    readonly events: readonly ICampaignEvent[];
    readonly expectedPostStateDigest: string | null;
    readonly intentFingerprint?: string | null;
    /** Journal-private source facts for this command; rides the terminal event. */
    readonly sourcePrivate?: ICampaignSourcePrivateEnvelope | null;
    /** An ApplyGmIntervention's intervention id, for `afterCommit` only. */
    readonly gmInterventionId?: string;
    /** A journey's destination, for `afterCommit` only. */
    readonly travelToSystemId?: string;
    /** Override the derived human principal (e.g. migration imports). */
    readonly principal?: IResolvedJournalPrincipal;
    /**
     * The branch this command lands on. Defaults to genesis, so every
     * caller that has not been taught about branches writes exactly
     * where it always did.
     */
    readonly branchId?: string;
    /**
     * The journal revision this batch must land on. Absent, the first
     * event's sequence is used - today's value. Present, it is the
     * branch head the batch was aimed at, which diverges from sequence
     * the moment a candidate is not root.
     */
    readonly expectedRevision?: number;
  },
  afterCommit: CampaignCommandCommitHook | undefined,
  controls: ICampaignAppendControls,
  canWrite?: CampaignCommandGuard,
): Promise<CampaignBatchAppendResult | ICampaignAppendRefusal> {
  const batch = toJournalBatch(input);
  const { guard, onCommitted, onNotCommitted } = controls;
  const controlled =
    guard !== undefined ||
    onCommitted !== undefined ||
    onNotCommitted !== undefined;
  if (controlled && !(journal instanceof SQLiteEventJournalWriter)) {
    return { kind: 'refused', reason: CAMPAIGN_APPEND_CONTROLS_UNSUPPORTED };
  }
  let committed: ICampaignCommittedBatch | null = null;
  let recordedBefore = false;
  let notificationError: { readonly error: unknown } | undefined;
  const result =
    journal instanceof SQLiteEventJournalWriter
      ? await journal.appendWithExtension(
          batch,
          (db, append) => {
            if (journal.hasCommandId(batch.commandId)) {
              recordedBefore = true;
              return append();
            }
            // A live host may predate the damage. Do not rewrite its row
            // or append events even if its in-memory state is still sound.
            if (canWrite && !canWrite(db, input.campaignId))
              return { kind: 'integrity-conflict' } as const;
            if (guard !== undefined) {
              const refusal = guard(db);
              rejectPreparedThenable(refusal);
              if (refusal !== null) return refusal;
            }
            // P2CG1R: an admitted batch that does not commit here signals
            // in this synchronous span, never from a later continuation.
            try {
              const appended = append();
              if (appended.kind !== 'committed') {
                signalNotCommitted(onNotCommitted);
                return appended;
              }
              afterCommit?.(db, input.campaignId, input);
              const { receipt } = appended;
              committed = Object.freeze({
                campaignId: input.campaignId,
                commandId: receipt.commandId,
                commandDigest: receipt.commandDigest,
                firstCommitPosition: receipt.firstCommitPosition,
                lastCommitPosition: receipt.lastCommitPosition,
                eventCount: receipt.eventCount,
              });
              return appended;
            } catch (error) {
              signalNotCommitted(onNotCommitted);
              throw error;
            }
          },
          onCommitted &&
            (() => {
              if (committed === null) return;
              try {
                onCommitted(committed);
              } catch (error) {
                notificationError = { error };
              }
            }),
        )
      : await journal.append(batch);
  if (result.kind === 'refused') return result;
  if ('kind' in result && result.kind === 'committed') {
    return {
      kind: 'committed',
      receipt: {
        ...result.receipt,
        intentFingerprint: input.intentFingerprint ?? null,
        events: result.events.map(envelopeOf),
      },
      expectedPostStateDigest: input.expectedPostStateDigest,
      ...(recordedBefore ? { recordedBefore } : {}),
      ...(notificationError === undefined ? {} : { notificationError }),
    };
  }
  if (result.kind === 'revision-conflict') {
    return {
      kind: 'sequence-conflict',
      expectedNextSequence: result.expectedRevision,
      actualNextSequence: result.actualRevision,
    };
  }
  if (result.kind === 'command-identity-conflict') {
    return { kind: 'command-identity-conflict', commandId: result.commandId };
  }
  return { kind: 'integrity-conflict' };
}

export {
  CAMPAIGN_STREAM_TYPE,
  CampaignStaleBranchError,
} from '@/lib/campaign/sync/campaignBranchRule';

/** `ICampaignEventStore` over the shared journal, written one command batch at a time. */
export class JournalCampaignEventStore implements ICampaignEventStore {
  // Port members are assigned only when a server site passes capabilityPorts; declare keeps them on the type with no runtime emit and no class/interface merge.
  declare readBranch: IEventHistoryBranchPort['readBranch'];
  declare requireBranch: IEventHistoryBranchPort['requireBranch'];
  declare readEffectiveHead: IEventHistoryBranchPort['readEffectiveHead'];
  declare requireEffectiveHead: IEventHistoryBranchPort['requireEffectiveHead'];
  declare createBranch: IEventHistoryBranchPort['createBranch'];
  declare transitionBranchStatus: IEventHistoryBranchPort['transitionBranchStatus'];
  declare bindCampaignSessionParticipant: ICampaignSessionParticipantPort['bindCampaignSessionParticipant'];
  declare activeCampaignSessionMembership: ICampaignSessionParticipantPort['activeCampaignSessionMembership'];
  declare isActiveCampaignGm: ICampaignSessionParticipantPort['isActiveCampaignGm'];
  declare campaignHasAnyActiveSeat: ICampaignSessionParticipantPort['campaignHasAnyActiveSeat'];
  declare isActiveCampaignSeat: ICampaignSessionParticipantPort['isActiveCampaignSeat'];
  declare listActiveCampaignSessionParticipants: ICampaignSessionParticipantPort['listActiveCampaignSessionParticipants'];
  declare revokeCampaignSessionParticipant: ICampaignSessionParticipantPort['revokeCampaignSessionParticipant'];
  declare isRevokedCampaignSessionParticipant: ICampaignSessionParticipantPort['isRevokedCampaignSessionParticipant'];
  declare readParticipantDeliveryCursor: IParticipantDeliveryCursorPort['readParticipantDeliveryCursor'];
  declare recordParticipantAcknowledgement: IParticipantDeliveryCursorPort['recordParticipantAcknowledgement'];
  /** The saved-record rewrite a server binder installs; absent in a browser. */
  declare rewriteRecordAfterCommand?: CampaignCommandCommitHook;
  declare canAppendCampaignCommand?: CampaignCommandGuard;
  /** The last head `highestSequence` read per campaign; the next read pages on from it. */
  private readonly heads = new Map<string, ICampaignJournalHead>();

  public constructor(
    private readonly journal: IEventJournal<ICampaignJournalEnvelope>,
    /**
     * Where the stream's effective branch is read from.
     * ABSENT by default, and every production site constructs it that
     * way today: without it this store writes on genesis exactly as it
     * did before branches existed. Handed one, the branch id is derived
     * from the effective head instead of assumed, which is what lets an
     * activation move it without touching this class.
     */
    private readonly branches?: SQLiteEventHistoryBranchStore,
    options?: {
      readonly capabilityPorts?: JournalCapabilityPortsBinder;
    },
  ) {
    // Server construction passes bindJournalCapabilityPorts. Client-reachable
    // sites omit it so the bundler never follows journalCapabilityPorts into
    // node:crypto. Branch methods stay undefined when branches is omitted
    // so the structural guard cannot report a store that has no branch table.
    options?.capabilityPorts?.(this, branches);
  }

  /** The branch this command lands on - see `campaignBranchRule`. */
  private resolveBranchId(campaignId: string, requested?: string): string {
    return resolveCampaignBranchId(campaignId, requested, this.branches);
  }

  /**
   * The D10 batch commit the host's command->append pipeline calls: one
   * command's whole contiguous event batch plus its expected post-state digest,
   * committed atomically at the expected head. A store a server binder gave
   * `rewriteRecordAfterCommand` runs it in the append's transaction.
   */
  appendCommandBatch = async (
    campaignId: string,
    input: ICampaignCommandBatchInput,
  ): Promise<CampaignBatchAppendResult> => {
    const result = await this.appendControlledCommandBatch(
      campaignId,
      input,
      {},
    );
    if (result.kind === 'refused') {
      throw new Error('Only a supplied append control can refuse a batch');
    }
    return result;
  };

  /**
   * P2CG1B: same order, so a duplicate is never guarded, notified or refused.
   * Another writer can record the id between the lookup and the append's
   * transaction. SQLite returns the original receipt for an exact batch.
   * If the timestamps differ, check whether the same work won the race.
   */
  appendControlledCommandBatch = async (
    campaignId: string,
    input: ICampaignCommandBatchInput,
    controls: ICampaignAppendControls,
  ): Promise<CampaignBatchAppendResult | ICampaignAppendRefusal> => {
    // Before the duplicate check: a command naming the wrong branch is
    // refused whether or not it was seen before.
    const branchId = this.resolveBranchId(campaignId, input.branchId);
    const prior = await this.answerRecordedCommand(campaignId, input);
    if (prior) return prior;
    const appended = await appendControlledCampaignBatch(
      this.journal,
      {
        campaignId,
        branchId,
        commandId: input.commandId,
        intentFingerprint: input.intentFingerprint,
        events: input.events,
        expectedPostStateDigest: input.expectedPostStateDigest,
        expectedRevision: input.expectedRevision,
        gmInterventionId: input.gmInterventionId,
        travelToSystemId: input.travelToSystemId,
      },
      this.rewriteRecordAfterCommand,
      controls,
      this.canAppendCampaignCommand,
    );
    if (appended.kind === 'committed' && appended.recordedBefore) {
      // The writer checked the entire batch, including campaign and intent.
      const { commandId, intentFingerprint, events } = appended.receipt;
      return {
        kind: 'duplicate-command',
        receipt: { commandId, intentFingerprint, events },
      };
    }
    if (appended.kind !== 'command-identity-conflict') return appended;
    // Another campaign's receipt cannot answer for this one.
    return (await this.answerRecordedCommand(campaignId, input)) ?? appended;
  };

  /** Only the same work on the same campaign can reuse a receipt. */
  private async answerRecordedCommand(
    campaignId: string,
    input: ICampaignCommandBatchInput,
  ): Promise<CampaignBatchAppendResult | null> {
    const prior = await this.getCommandReceipt(campaignId, input.commandId);
    if (!prior) return null;
    return prior.intentFingerprint === (input.intentFingerprint ?? null)
      ? { kind: 'duplicate-command', receipt: prior }
      : { kind: 'command-identity-conflict', commandId: input.commandId };
  }

  getCommandReceipt = async (
    campaignId: string,
    commandId: string,
  ): Promise<ICampaignCommandReceipt | null> => {
    const highWater = await this.journal.captureHighWater();
    if (highWater.commitPosition === 0) return null;
    const rows = await this.journal.readEventHistory({
      selector: { kind: 'correlation', id: commandId },
      afterCommitPosition: 0,
      throughCommitPosition: highWater.commitPosition,
      limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
    });
    const [first] = rows;
    if (!first || first.streamId !== campaignId) return null;
    return {
      commandId,
      intentFingerprint: first.payload.intentFingerprint ?? null,
      events: rows.map(envelopeOf),
    };
  };

  /**
   * One combat outcome's consequences and inbox receipt, committed through
   * the SQLite journal's outcome inbox (throws on any other journal). A
   * store a server binder gave `rewriteRecordAfterCommand` passes it, so
   * the inbox rewrites the saved record in the append's transaction on the
   * outcome's first receipt only.
   */
  appendCombatOutcomeBatch = async (
    campaignId: string,
    input: {
      readonly outcomeId: string;
      readonly outcomeVersion: number;
      readonly commandId: string;
      readonly events: readonly ICampaignEvent[];
      readonly expectedPostStateDigest: string;
    },
  ): Promise<CampaignCombatOutcomeInboxResult> => {
    if (!(this.journal instanceof SQLiteEventJournalWriter)) {
      throw new Error('Campaign outcome inbox requires a SQLite journal');
    }
    return appendCampaignCombatOutcomeBatch(
      this.journal,
      { campaignId, ...input },
      this.rewriteRecordAfterCommand,
      this.canAppendCampaignCommand,
    );
  };

  getEvents = async (
    campaignId: string,
    fromSeq = 0,
    limit?: number,
  ): Promise<readonly ICampaignEvent[]> =>
    readCampaignJournalEvents(this.journal, campaignId, fromSeq, limit);

  /** The post-state digest in the row of the event at `sequence`, if any. */
  getRecordedStateDigest = async (
    campaignId: string,
    sequence: number,
  ): Promise<string | null> => {
    const [row] = await this.journal.readStream({
      streamType: CAMPAIGN_STREAM_TYPE,
      streamId: campaignId,
      branchId: ROOT_EVENT_BRANCH_ID,
      // Exclusive; sequence N is at revision N + 1.
      afterRevision: sequence,
      limit: 1,
    });
    return row && envelopeOf(row).sequence === sequence
      ? row.payload.expectedPostStateDigest
      : null;
  };

  /**
   * The highest committed sequence, or -1 for an empty stream. Reads only
   * the rows after the head this store last read for the campaign (all of
   * them on its first read), so rows any writer appended since are seen.
   */
  highestSequence = async (campaignId: string): Promise<number> => {
    const head = await readCampaignJournalHead(
      this.journal,
      campaignId,
      this.heads.get(campaignId) ?? null,
    );
    if (head === null) return -1;
    this.heads.set(campaignId, head);
    return head.sequence;
  };
}
