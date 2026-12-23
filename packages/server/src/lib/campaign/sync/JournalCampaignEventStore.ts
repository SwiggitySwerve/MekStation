/**
 * Journal-backed campaign event store (design-campaign-authority-and-sync
 * task 5.1 — absorbed adopt PR 1).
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
 * sequence (finding #70).
 *
 * Cutover flag: `CAMPAIGN_JOURNAL_AUTHORITY_ENABLED` is `true` (U35d, owner
 * decision OD-mvp-hard-cutover). `isCampaignJournalAuthorityEnabled`
 * answers it, so a campaign create or adoption appends its genesis and
 * journal-native marker, and `createDefaultCampaignEventStore` returns this
 * store to a caller that passes a journal factory. Explicit test/dev
 * adapters remain available either way.
 *
 * @spec openspec/changes/design-campaign-authority-and-sync/design.md (D1, D10)
 * @spec openspec/changes/design-campaign-authority-and-sync/specs/coop-campaign-sync/spec.md
 * @spec openspec/changes/design-campaign-authority-and-sync/specs/event-store/spec.md
 */

import type Database from 'better-sqlite3';

import { sha256 } from 'js-sha256';

import type { ICampaignSourcePrivateEnvelope } from '@/lib/campaign/authority/campaignSourcePrivateEnvelope';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import type {
  ICampaignSessionParticipantPort,
  IEventHistoryBranchPort,
  IParticipantDeliveryCursorPort,
} from '@/lib/events/storeCapabilityPorts';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { resolveCampaignBranchId } from '@/lib/campaign/sync/campaignBranchRule';
import { campaignEventEntityRefs } from '@/lib/campaign/sync/campaignEventEntityRefs';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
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
import {
  CAMPAIGN_APPEND_CONTROLS_UNSUPPORTED,
  CampaignEventSequenceCollisionError,
  type CampaignCombatOutcomeInboxResult,
  type ICampaignAppendControls,
  type ICampaignAppendRefusal,
  type ICampaignCommandBatchInput,
  type ICampaignCommandReceipt,
  type ICampaignCommittedBatch,
  type ICampaignEventStore,
} from './ICampaignEventStore';
import { InMemoryCampaignEventStore } from './InMemoryCampaignEventStore';

/** The journal stream type every campaign stream lives under (design D1). */
export const CAMPAIGN_STREAM_TYPE = 'campaign' as const;

/**
 * Cutover flag, on in production with no override (U35d): the campaign
 * routes read it through `isCampaignJournalAuthorityEnabled`, so every
 * create and adoption appends its genesis and journal-native marker, and
 * `createDefaultCampaignEventStore` returns the journal store to a caller
 * that passes a journal factory.
 */
export const CAMPAIGN_JOURNAL_AUTHORITY_ENABLED = true;

/**
 * The durable journal envelope for one campaign event. The expected
 * post-state digest travels inside the canonical payload of its command's
 * FINAL event (null elsewhere), so the digest commits atomically with the
 * batch and is protected by the journal's own event digest chain.
 */
export interface ICampaignJournalEnvelope {
  readonly campaignEvent: ICampaignEvent;
  readonly expectedPostStateDigest: string | null;
  /** Stable identity of the client intent that produced this command. */
  readonly intentFingerprint: string | null;
  /**
   * Journal-private source facts (D12, task 6.1) -- a SIBLING of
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
      /** The P2CG1B commit notification threw; the batch is durable regardless. */
      readonly notificationError?: { readonly error: unknown };
    }
  | {
      readonly kind: 'duplicate-command';
      readonly receipt: ICampaignCommandReceipt;
    }
  | CampaignBatchAppendFailure;

/**
 * Deterministic digest of a campaign state projection — the digest the
 * source derives BEFORE commit and re-derives AFTER applying the committed
 * batch; inequality means the projection is quarantined, never fanned out
 * (D10).
 */
export function computeCampaignStateDigest(
  state: ICampaignAuthoritativeState,
): string {
  return sha256(new TextEncoder().encode(canonicalizeJsonV1(state)));
}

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
   * Journal-private source facts for this command (D12). Rides the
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
  if (input.events.length === 0) {
    throw new Error('A campaign command batch must contain at least one event');
  }
  input.events.forEach((event, index) => {
    if (event.sequence !== input.events[0].sequence + index) {
      throw new Error('Campaign command batch sequences must be contiguous');
    }
  });
  return {
    streamType: CAMPAIGN_STREAM_TYPE,
    streamId: input.campaignId,
    expectedBranchId: input.branchId ?? ROOT_EVENT_BRANCH_ID,
    expectedRevision: input.expectedRevision ?? input.events[0].sequence,
    commandId: input.commandId,
    events: input.events.map((event, index) =>
      toAppendEvent(
        input.campaignId,
        input.commandId,
        index,
        event,
        index === input.events.length - 1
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
      campaignPrincipal(input.campaignId, input.events[0].authorPlayerId),
  };
}

/**
 * Runs on a SQLite journal writer's handle inside a campaign command's or
 * combat outcome's append transaction, after the batch committed; a throw
 * rolls the append back. Server sites pass the saved-record rewrite (U35e,
 * U35g). A campaign command's call also hands it the committed batch: its
 * events and, for an ApplyGmIntervention, the intervention id (U97), or for a
 * journey its destination; a combat outcome's call hands it none.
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

/** The append below with no operation controls; its result cannot be a refusal. */
export async function appendCampaignCommandBatch(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  input: Parameters<typeof appendControlledCampaignBatch>[1],
  afterCommit?: CampaignCommandCommitHook,
): Promise<CampaignBatchAppendResult> {
  const result = await appendControlledCampaignBatch(
    journal,
    input,
    afterCommit,
    {},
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
 * typed `sequence-conflict` with nothing applied (all-or-nothing). With
 * `afterCommit` and a SQLite writer, the append runs in the writer's
 * extension and `afterCommit` runs on its handle in the same transaction,
 * handed the batch's events and `gmInterventionId` (which the journal batch
 * never carries), when the batch committed and its command id had no
 * recorded batch before
 * (the writer answers a recorded id with that batch, which must not run the
 * hook twice); any other journal appends as before.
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

async function appendControlledCampaignBatch(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  input: {
    readonly campaignId: string;
    readonly commandId: string;
    readonly events: readonly ICampaignEvent[];
    readonly expectedPostStateDigest: string | null;
    readonly intentFingerprint?: string | null;
    /** Journal-private source facts for this command (D12); rides the terminal event. */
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
     * the moment a candidate is not root (finding #70).
     */
    readonly expectedRevision?: number;
  },
  afterCommit: CampaignCommandCommitHook | undefined,
  controls: ICampaignAppendControls,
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
  let notificationError: { readonly error: unknown } | undefined;
  const result =
    (afterCommit !== undefined || controlled) &&
    journal instanceof SQLiteEventJournalWriter
      ? await journal.appendWithExtension(
          batch,
          (db, append) => {
            const recorded =
              db
                .prepare(
                  'SELECT 1 AS ok FROM event_journal_batches WHERE command_id = ?',
                )
                .get(batch.commandId) !== undefined;
            if (recorded) return append();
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
  appendCampaignCombatOutcomeBatch,
  _setFailReceiptInsertForTests,
} from './campaignCombatOutcomeInbox';

/**
 * `ICampaignEventStore` over the shared journal. Single-event appends are
 * one-event command batches (commandId = the deterministic event id), so
 * the existing `CampaignEventLog` facade and host keep working unchanged
 * with the cutover flag on.
 */
export { CampaignStaleBranchError } from '@/lib/campaign/sync/campaignBranchRule';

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
  /** The last head `highestSequence` read per campaign; the next read pages on from it. */
  private readonly heads = new Map<string, ICampaignJournalHead>();

  public constructor(
    private readonly journal: IEventJournal<ICampaignJournalEnvelope>,
    /**
     * Where the stream's effective branch is read from (task 16.2).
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
    // sites omit it so webpack never follows journalCapabilityPorts into
    // node:crypto. Branch methods stay undefined when branches is omitted
    // so the structural guard cannot report a store that has no branch table.
    options?.capabilityPorts?.(this, branches);
  }

  /** The branch this command lands on - see `campaignBranchRule`. */
  private resolveBranchId(campaignId: string, requested?: string): string {
    return resolveCampaignBranchId(campaignId, requested, this.branches);
  }

  /**
   * The D10 batch capability the host's command->append pipeline detects
   * (task 1.2): one command's whole contiguous event batch plus its
   * expected post-state digest, committed atomically at the expected head.
   * Absent on the in-memory store, so a host over it (a caller that passed
   * no journal) keeps the legacy per-event path. A store a server binder
   * gave `rewriteRecordAfterCommand` runs it in the append's transaction.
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

  /** P2CG1B: same order, so a duplicate is never guarded, notified or refused. */
  appendControlledCommandBatch = async (
    campaignId: string,
    input: ICampaignCommandBatchInput,
    controls: ICampaignAppendControls,
  ): Promise<CampaignBatchAppendResult | ICampaignAppendRefusal> => {
    // Before the duplicate check: a command naming the wrong branch is
    // refused whether or not it was seen before.
    const branchId = this.resolveBranchId(campaignId, input.branchId);
    const prior = await this.getCommandReceipt(campaignId, input.commandId);
    if (prior) {
      return prior.intentFingerprint === (input.intentFingerprint ?? null)
        ? { kind: 'duplicate-command', receipt: prior }
        : {
            kind: 'command-identity-conflict',
            commandId: input.commandId,
          };
    }
    return appendControlledCampaignBatch(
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
    );
  };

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
    if (rows.length === 0 || rows[0].streamId !== campaignId) return null;
    return {
      commandId,
      intentFingerprint: rows[0].payload.intentFingerprint ?? null,
      events: rows.map(envelopeOf),
    };
  };

  /**
   * One combat outcome's consequences and inbox receipt, committed through
   * the SQLite journal's outcome inbox (throws on any other journal). A
   * store a server binder gave `rewriteRecordAfterCommand` passes it, so
   * the inbox rewrites the saved record in the append's transaction on the
   * outcome's first receipt only (U35g).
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
    );
  };

  appendEvent = async (
    campaignId: string,
    event: ICampaignEvent,
  ): Promise<void> => {
    const result = await appendCampaignCommandBatch(this.journal, {
      campaignId,
      branchId: this.resolveBranchId(campaignId),
      commandId: `campaign-event:${campaignId}:${event.sequence}`,
      events: [event],
      // Single-event facade appends carry no derived post-state digest.
      expectedPostStateDigest: null,
      intentFingerprint: null,
    });
    if (result.kind === 'committed') return;
    throw new CampaignEventSequenceCollisionError(campaignId, event.sequence);
  };

  getEvents = async (
    campaignId: string,
    fromSeq = 0,
  ): Promise<readonly ICampaignEvent[]> =>
    readCampaignJournalEvents(this.journal, campaignId, fromSeq);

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

/**
 * Production factory (the cutover flag point). With
 * `CAMPAIGN_JOURNAL_AUTHORITY_ENABLED` on, a caller that passes a journal
 * factory gets a `JournalCampaignEventStore` over the journal it opens; a
 * caller that passes none gets the in-memory store. Its one production
 * caller, coopRuntimeSession, passes none.
 */
export function createDefaultCampaignEventStore(deps?: {
  /**
   * A FACTORY, not a handle: it is called once, only on the journal
   * branch, so the flag stays the one switch and nothing opens the
   * database for the in-memory branch.
   */
  readonly journal?: () => IEventJournal<ICampaignJournalEnvelope>;
}): ICampaignEventStore {
  if (CAMPAIGN_JOURNAL_AUTHORITY_ENABLED && deps?.journal) {
    // No capabilityPorts: this factory is imported by client-reachable
    // coopRuntimeSession. Ports are server capabilities and would pull
    // journalCapabilityPorts (SQLite / node:crypto) into the client bundle.
    return new JournalCampaignEventStore(deps.journal());
  }
  return new InMemoryCampaignEventStore();
}
