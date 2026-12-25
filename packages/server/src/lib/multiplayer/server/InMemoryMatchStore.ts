/**
 * InMemoryMatchStore — dev-only `IMatchStore` implementation backed by
 * a `Map<matchId, {meta, events}>`. Loud startup warning so nobody
 * mistakes this for a production store.
 *
 * Why a class even though state is just a Map: lets multiple instances
 * coexist in tests (each test makes its own store, so cross-test bleed
 * is structurally impossible).
 */

import type { IBranchCreationSeam } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IMatchRecord } from '@/lib/multiplayer/server/InMemoryMatchStore.record';
import type {
  IMatchCommandBatch,
  IMatchCommandReceipt,
  MatchBatchAppendResult,
} from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type {
  IMatchJournalAuthorityBaseline,
  IMatchJournalAuthorityStarted,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { InMemoryStoreCapabilityPorts } from '@/lib/events/inMemoryStoreCapabilityPorts';
import { deepFreeze, eventStorageCopy } from '@/lib/events/replay/eventValues';
import { nextMatchSequenceAfter } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import {
  RoomCodeCollisionError,
  MatchNotFoundError,
  MatchStoreSequenceCollisionError,
  type IHomeGuestBook,
  type IMatchMeta,
  type IMatchMetaPatch,
  type IMatchCombatOutcomeOutbox,
  type IMatchPublication,
  type IMatchStore,
  type IPublicationOutboxStore,
  type MatchMetaUpdateResult,
} from '@/lib/multiplayer/server/IMatchStore';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { normalizeRoomCode } from '@/lib/p2p/roomCodes';
import { assertMatchCreateStatus } from '@/types/multiplayer/MatchStatus';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import { InMemoryHomeGuestBook } from './homeGuestBook';
import {
  firstNonContiguousSequence,
  matchCommandFingerprint,
  matchesCommandFingerprint,
  commandRequestFields,
  matchesCommandRequest,
  reusesSupersededCommand,
} from './matchCommandBatch';
import { lobbyMatchMeta, metaRevision, patchMatchMeta } from './matchRoomCodes';

// =============================================================================
// Store
// =============================================================================

export class InMemoryMatchStore
  extends InMemoryStoreCapabilityPorts
  implements IMatchStore, IPublicationOutboxStore
{
  private readonly records = new Map<string, IMatchRecord>();
  readonly homeGuests: IHomeGuestBook = new InMemoryHomeGuestBook();
  /**
   * Wave 3b: secondary index `normalizedRoomCode -> matchId`. Updated
   * on every meta mutation that touches `roomCode`. Cleared when the
   * match transitions to `active`/`completed` so an invite stops
   * resolving once the match starts.
   */
  private readonly roomCodeIndex = new Map<string, string>();

  /**
   * Create the store. By default, emits the dev-only warning on
   * construction (set `quiet: true` in tests to silence).
   */
  constructor(
    options: { quiet?: boolean; branchCreationSeam?: IBranchCreationSeam } = {},
  ) {
    super(options.branchCreationSeam);
    if (!options.quiet) {
      logger.warn(
        '[InMemoryMatchStore] dev-only store in use; configure a persistent store for production',
      );
    }
  }

  createMatch = async (
    meta: IMatchMeta,
    initialEvents: readonly IGameEvent[] = [],
  ): Promise<string> => {
    if (this.records.has(meta.matchId)) {
      throw new Error(
        `Match already exists in store: ${meta.matchId} (call createMatch with a fresh id)`,
      );
    }
    assertMatchCreateStatus(meta.status);
    meta = deepFreeze(eventStorageCopy(lobbyMatchMeta(meta)));
    this.assertRoomCodeAvailable(meta);
    const sequences = new Set<number>();
    for (const event of initialEvents) {
      if (sequences.has(event.sequence)) {
        throw new MatchStoreSequenceCollisionError(
          meta.matchId,
          event.sequence,
        );
      }
      sequences.add(event.sequence);
    }
    this.records.set(meta.matchId, {
      meta,
      events: [...initialEvents],
      sequences,
      receipts: new Map(),
      supersededReceipts: [],
      publications: new Map(),
      combatOutcome: null,
      supersededOutcomes: [],
      started: null,
      baseline: null,
      importedLegacy: false,
      closed: false,
    });
    if (meta.roomCode) {
      this.roomCodeIndex.set(normalizeRoomCode(meta.roomCode), meta.matchId);
    }
    return meta.matchId;
  };

  appendEvent = async (matchId: string, event: IGameEvent): Promise<void> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    if (rec.sequences.has(event.sequence)) {
      throw new MatchStoreSequenceCollisionError(matchId, event.sequence);
    }
    // Transactional all-or-nothing semantics: only mutate the record
    // after both checks pass. If we ever made this network-backed we'd
    // wrap append+sequence-mark in a single SQL transaction.
    rec.events.push(event);
    rec.sequences.add(event.sequence);
    rec.meta = Object.freeze({
      ...rec.meta,
      updatedAt: new Date().toISOString(),
    });
  };

  /**
   * Append a whole command atomically (umbrella task 2.2 - the in-memory
   * store as a CONTRACT-COMPATIBLE dev/test adapter).
   *
   * Deliberately identical in behaviour to `DurableMatchStore`, and
   * proven so by a shared contract suite rather than by inspection. A
   * dev adapter that answers differently is worse than none: every test
   * written against it would be describing a store that production does
   * not have.
   *
   * Atomicity here is not a transaction but the same guarantee reached
   * differently - every check runs before anything is written, and the
   * writes that follow cannot fail.
   */
  appendCommandBatch = async (
    matchId: string,
    batch: IMatchCommandBatch,
  ): Promise<MatchBatchAppendResult> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    if (batch.events.length === 0) {
      // An empty batch would commit a receipt for a command that did
      // nothing, and a later retry would then "succeed" having still
      // done nothing.
      return { kind: 'empty-batch' };
    }
    const offending = firstNonContiguousSequence(batch);
    if (offending !== null) {
      return {
        kind: 'non-contiguous',
        expectedRevision: batch.expectedRevision,
        offendingSequence: offending,
      };
    }

    const fingerprint = matchCommandFingerprint(batch);
    // Identity FIRST, exactly as the durable store orders it: a retry
    // that arrives after someone else moved the stream is still a
    // retry, and reporting it as a revision conflict would send the
    // caller off to rebuild state it already has.
    const prior = rec.receipts.get(batch.commandId);
    if (prior) {
      return matchesCommandFingerprint(prior.fingerprint, batch) &&
        matchesCommandRequest(prior, batch)
        ? { kind: 'duplicate-command', receipt: prior }
        : { kind: 'integrity-conflict', commandId: batch.commandId };
    }
    // Before the head check, like identity above: an archived command
    // cannot commit on the replacement branch at any revision.
    if (
      rec.supersededReceipts.some(
        (receipt) =>
          receipt.commandId === batch.commandId &&
          reusesSupersededCommand(receipt, batch),
      )
    ) {
      return {
        kind: 'integrity-conflict',
        commandId: batch.commandId,
        superseded: true,
      };
    }

    const head = liveHeadSequence(rec.events);
    if (head !== batch.expectedRevision) {
      return {
        kind: 'revision-conflict',
        expectedRevision: batch.expectedRevision,
        actualRevision: head,
      };
    }
    if (batch.journalAuthorityStarted && rec.started != null) {
      throw new Error('journal-authority-started already exists');
    }
    if (batch.combatOutcome && rec.combatOutcome != null) {
      throw new Error('combat-outcome already exists');
    }

    const committedAt = new Date().toISOString();
    const first = itemAt(batch.events, 0).sequence;
    const last = itemAt(batch.events, batch.events.length - 1).sequence;
    const receipt: IMatchCommandReceipt = {
      commandId: batch.commandId,
      actorId: batch.actorId,
      matchId,
      firstRevision: first,
      lastRevision: last,
      eventCount: batch.events.length,
      fingerprint,
      expectedPostStateDigest: batch.expectedPostStateDigest ?? null,
      committedAt,
      ...commandRequestFields(batch),
    };
    for (const event of batch.events) {
      rec.events.push(event);
      rec.sequences.add(event.sequence);
      // The publication row lands beside its event, in the same
      // all-or-nothing step the durable store uses. A commit with no
      // publication record is an event nobody is ever told about.
      rec.publications.set(event.sequence, {
        record: {
          matchId,
          sequence: event.sequence,
          commandId: batch.commandId,
          event,
          createdAt: committedAt,
        },
        publishedAt: null,
      });
    }
    rec.receipts.set(batch.commandId, receipt);
    if (batch.journalAuthorityStarted) {
      rec.started = {
        ...batch.journalAuthorityStarted,
        committedAt,
      };
    }
    if (batch.combatOutcome) {
      rec.combatOutcome = {
        matchId,
        outcomeId: batch.combatOutcome.outcomeId,
        outcomeVersion: batch.combatOutcome.outcomeVersion,
        outcome: batch.combatOutcome.outcome,
        createdAt: committedAt,
        publishedAt: null,
      };
    }
    rec.meta = Object.freeze({ ...rec.meta, updatedAt: committedAt });
    return { kind: 'committed', receipt };
  };

  getCommandReceipt = async (
    matchId: string,
    commandId: string,
  ): Promise<IMatchCommandReceipt | null> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    return rec.receipts.get(commandId) ?? null;
  };

  getLastCommandReceipt = async (
    matchId: string,
  ): Promise<IMatchCommandReceipt | null> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    let latest: IMatchCommandReceipt | null = null;
    for (const receipt of Array.from(rec.receipts.values())) {
      if (latest == null || receipt.lastRevision > latest.lastRevision) {
        latest = receipt;
      }
    }
    return latest;
  };

  /**
   * Drop the live tail from `fromSequence` inclusive. Same observable
   * behaviour as the durable sibling move: head, getEvents,
   * last-receipt, and pending outbox all answer the prefix so the cut
   * sequence is free.
   */
  supersedeFrom = async (
    matchId: string,
    fromSequence: number,
    at: string,
  ): Promise<void> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    if (
      rec.combatOutcome &&
      hasCommittedGameEnded(
        rec.events.filter((event) => event.sequence >= fromSequence),
      )
    ) {
      rec.supersededOutcomes.push({
        ...rec.combatOutcome,
        supersededAt: at,
        supersededFromSequence: fromSequence,
      });
      rec.combatOutcome = null;
    }
    rec.events = rec.events.filter((event) => event.sequence < fromSequence);
    for (const sequence of Array.from(rec.sequences)) {
      if (sequence >= fromSequence) rec.sequences.delete(sequence);
    }
    for (const sequence of Array.from(rec.publications.keys())) {
      if (sequence >= fromSequence) rec.publications.delete(sequence);
    }
    for (const [commandId, receipt] of Array.from(rec.receipts.entries())) {
      if (receipt.lastRevision >= fromSequence) {
        rec.supersededReceipts.push(receipt);
        rec.receipts.delete(commandId);
      }
    }
  };

  hasSupersededCommand = async (
    matchId: string,
    commandId: string,
  ): Promise<boolean> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    return rec.supersededReceipts.some(
      (receipt) => receipt.commandId === commandId,
    );
  };

  getJournalAuthorityStarted = async (
    matchId: string,
  ): Promise<IMatchJournalAuthorityStarted | null> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    return rec.started;
  };

  getCombatOutcomeOutbox = async (
    matchId: string,
  ): Promise<IMatchCombatOutcomeOutbox | null> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    return rec.combatOutcome;
  };

  listPendingOutcomeMatchIds = async (): Promise<readonly string[]> => {
    return Array.from(this.records.values()).flatMap(
      ({ meta, combatOutcome }) =>
        meta.status === 'completed' && combatOutcome?.publishedAt === null
          ? [meta.matchId]
          : [],
    );
  };

  markCombatOutcomePublished = async (
    matchId: string,
    outcomeId: string,
  ): Promise<void> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    const current = rec.combatOutcome;
    if (current == null || current.outcomeId !== outcomeId) return;
    if (current.publishedAt != null) return;
    rec.combatOutcome = {
      ...current,
      publishedAt: new Date().toISOString(),
    };
  };

  getJournalAuthorityBaseline = (
    matchId: string,
  ): IMatchJournalAuthorityBaseline | null => {
    const rec = this.records.get(matchId);
    return rec?.baseline ?? null;
  };

  insertJournalAuthorityBaseline = (
    baseline: IMatchJournalAuthorityBaseline,
  ): void => {
    const rec = this.records.get(baseline.streamId);
    if (!rec) throw new MatchNotFoundError(baseline.streamId);
    if (rec.baseline != null) {
      throw new Error('journal-authority-baseline already exists');
    }
    rec.baseline = baseline;
  };

  hasImportedLegacyStream = (matchId: string): boolean => {
    const rec = this.records.get(matchId);
    return rec?.importedLegacy === true;
  };

  /** See `IPublicationOutboxStore.listPendingPublications`. */
  listPendingPublications = async (
    matchId: string,
  ): Promise<readonly IMatchPublication[]> => {
    const rec = this.records.get(matchId);
    if (!rec) return [];
    return Array.from(rec.publications.values())
      .filter((row) => row.publishedAt === null)
      .map((row) => row.record)
      .sort((a, b) => a.sequence - b.sequence);
  };

  /**
   * See `IPublicationOutboxStore.markPublicationsPublished`, and the
   * durable twin for why there is no "first mark wins" guard.
   */
  markPublicationsPublished = async (
    matchId: string,
    sequences: readonly number[],
  ): Promise<void> => {
    const rec = this.records.get(matchId);
    if (!rec) return;
    const publishedAt = new Date().toISOString();
    for (const sequence of sequences) {
      const row = rec.publications.get(sequence);
      if (row) row.publishedAt = publishedAt;
    }
  };

  getEvents = async (
    matchId: string,
    fromSeq = 0,
  ): Promise<readonly IGameEvent[]> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    if (fromSeq <= 0) {
      return rec.events.slice();
    }
    return rec.events.filter((e) => e.sequence >= fromSeq);
  };

  getMatchMeta = async (matchId: string): Promise<IMatchMeta> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    return rec.meta;
  };

  updateMatchMeta = async (
    matchId: string,
    patch: IMatchMetaPatch,
  ): Promise<void> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    this.applyMetaPatch(rec, patch);
  };

  updateMatchMetaIf = async (
    matchId: string,
    guard: { readonly expectedRevision: number },
    patch: IMatchMetaPatch,
  ): Promise<MatchMetaUpdateResult> => {
    const rec = this.records.get(matchId);
    if (!rec) throw new MatchNotFoundError(matchId);
    if (metaRevision(rec.meta) !== guard.expectedRevision) {
      return { kind: 'conflict', meta: rec.meta };
    }
    this.applyMetaPatch(rec, patch);
    return { kind: 'applied', meta: rec.meta };
  };

  private applyMetaPatch(rec: IMatchRecord, patch: IMatchMetaPatch): void {
    const before = rec.meta;
    const nextMeta = patchMatchMeta(before, patch);
    this.assertRoomCodeAvailable(nextMeta);
    rec.meta = deepFreeze(eventStorageCopy(nextMeta));
    // Wave 3b: keep the roomCode index in sync. Invite codes are valid
    // ONLY while the match is in `lobby` status (per spec 4.4).
    if (before.roomCode && before.roomCode !== rec.meta.roomCode) {
      this.roomCodeIndex.delete(normalizeRoomCode(before.roomCode));
    }
    if (rec.meta.roomCode) {
      this.roomCodeIndex.set(
        normalizeRoomCode(rec.meta.roomCode),
        rec.meta.matchId,
      );
    }
  }

  private assertRoomCodeAvailable(meta: IMatchMeta): void {
    if (!meta.roomCode) return;
    const owner = this.roomCodeIndex.get(meta.roomCode);
    if (owner !== undefined && owner !== meta.matchId)
      throw new RoomCodeCollisionError(meta.roomCode);
  }

  getMatchByRoomCode = async (roomCode: string): Promise<IMatchMeta | null> => {
    const normalized = normalizeRoomCode(roomCode);
    const matchId = this.roomCodeIndex.get(normalized);
    if (!matchId) return null;
    const rec = this.records.get(matchId);
    if (!rec || rec.closed) return null;
    if (rec.meta.status !== 'lobby') return null;
    return rec.meta;
  };

  closeMatch = async (matchId: string): Promise<void> => {
    const rec = this.records.get(matchId);
    if (!rec || rec.closed) return; // idempotent — missing/closed is a no-op
    rec.closed = true;
    // Completing drops the invite code, which also frees its index entry.
    this.applyMetaPatch(rec, { status: 'completed' });
  };

  /**
   * Enumerate every tracked match, optionally filtered by `status`.
   * `add-matchmaking-and-spectator` (M3, design D2): the joinable-lobby
   * and spectatable-match queries read through this method. A `closed`
   * record reports its `completed` meta — consistent with `getMatchMeta`.
   */
  listMatches = async (
    filter: { readonly status?: IMatchMeta['status'] } = {},
  ): Promise<readonly IMatchMeta[]> => {
    const all = Array.from(this.records.values()).map((rec) => rec.meta);
    return filter.status
      ? all.filter((meta) => meta.status === filter.status)
      : all;
  };

  /**
   * `add-matchmaking-and-spectator` (M3): expose the same recovery hook
   * `DurableMatchStore` has so `isRecoverableMatchStore` is consistent
   * across stores. The in-memory store has nothing to recover after a
   * process restart, but a test-time store CAN hold `active` matches.
   */
  listActiveMatches = async (): Promise<readonly IMatchMeta[]> => {
    return this.listMatches({ status: 'active' });
  };

  // Test/observability helpers — not part of the IMatchStore contract.

  /** Number of matches currently tracked. */
  size = (): number => this.records.size;

  /** Drop everything. Used by tests for isolation. */
  _reset = (): void => {
    this.records.clear();
    this.roomCodeIndex.clear();
    this.clearPorts();
  };
}

/**
 * Next free sequence over the live (unsuperseded) events. Through the
 * named derivation so this store and `DurableMatchStore`'s commit-time
 * check cannot drift on the offset.
 */
function liveHeadSequence(events: readonly IGameEvent[]): number {
  const last = events[events.length - 1];
  return nextMatchSequenceAfter(last === undefined ? null : last.sequence);
}
