/**
 * Atomic match command batches (adopt-combat-event-journal-authority,
 * PR 1; umbrella section 3 `Atomic Command Event Batches`).
 *
 * The match store appends events one at a time, so a command producing
 * several events has no all-or-nothing boundary. A failure partway
 * through leaves a command half committed, and no reader afterwards can
 * distinguish that from a command that legitimately produced fewer
 * events. This is the contract that gives a command a boundary.
 *
 * Three properties, each of which stops meaning anything if dropped:
 *
 * - **Atomic.** Every event of the command commits, or none does.
 * - **Contiguous.** Revisions have no gaps, so a missing revision is a
 *   detectable fault rather than something readers must tolerate. A
 *   reader cannot tell a skipped revision from one it failed to receive.
 * - **Identified.** A command carries a stable identity, so a retry
 *   after an ambiguous failure is RECOGNISED rather than applied twice.
 *
 * The identity cuts both ways, which is why `integrity-conflict` is a
 * distinct answer from `duplicate-command`: the same id carrying
 * different work is not a retry, and treating it as one would let one
 * player's command be silently attributed to another's.
 *
 * @spec openspec/specs/multiplayer-server/spec.md (Combat Command Retry Is Idempotent)
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/tasks.md (3)
 */

import { createHash } from 'node:crypto';

import type { IMatchJournalAuthorityStarted } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

/**
 * The one terminal outcome a combat match can offer to its authoritative
 * command transaction. The store mints `createdAt` only when the batch commits.
 */
export interface IMatchCombatOutcomeOutboxInput {
  readonly outcomeId: string;
  readonly outcomeVersion: number;
  readonly outcome: ICombatOutcome;
}

/** Server-only receipt metadata. Neither field enters the event log or its digests. */
interface IMatchRequestIdentity {
  /** Canonical client request, absent for generated commands and old receipts. */
  readonly intentFingerprint?: string;
  /** The activated branch this host served when a command committed.
   * Absence cannot authorize extending a replacement after a crash. */
  readonly servedBranchId?: string;
}

/** One command's worth of events, offered as a single unit. */
export interface IMatchCommandBatch extends IMatchRequestIdentity {
  /** Stable identity — the same command retried carries the same id. */
  readonly commandId: string;
  /** Who issued it. Part of the identity fingerprint. */
  readonly actorId: string;
  /** The revision the caller believes the stream is at. */
  readonly expectedRevision: number;
  /** Ordered, contiguous from `expectedRevision`. */
  readonly events: readonly IGameEvent[];
  /**
   * Digest of the state the caller derived for AFTER this batch. Stored
   * with the receipt so a later apply can be checked against what the
   * author intended, rather than confirming itself.
   */
  readonly expectedPostStateDigest?: string | null;
  /** The journal-authority host path requires mirror failures to fail closed. */
  readonly journalAuthorityCommand?: true;
  /** First journal-authority command only; a second write fails. */
  readonly journalAuthorityStarted?: IMatchJournalAuthorityStarted;
  /** Terminal journal-authority command only; a second write fails. */
  readonly combatOutcome?: IMatchCombatOutcomeOutboxInput;
}

/** What the store recorded about a committed command. */
export interface IMatchCommandReceipt extends IMatchRequestIdentity {
  readonly commandId: string;
  readonly actorId: string;
  readonly matchId: string;
  /** First event's revision. */
  readonly firstRevision: number;
  /** Last event's revision — the head after this batch. */
  readonly lastRevision: number;
  readonly eventCount: number;
  readonly fingerprint: string;
  readonly expectedPostStateDigest: string | null;
  readonly committedAt: string;
}

/** Only the second database can raise this, after the match transaction
 * has committed. A failed transaction must never trigger automatic replay. */
export class CommittedMatchMirrorError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'CommittedMatchMirrorError';
  }
}

/** Preserve the shape of earlier receipts that carry neither field. */
export function commandRequestFields({
  intentFingerprint,
  servedBranchId,
}: IMatchRequestIdentity): IMatchRequestIdentity {
  return {
    ...(intentFingerprint === undefined ? {} : { intentFingerprint }),
    ...(servedBranchId === undefined ? {} : { servedBranchId }),
  };
}

export type MatchBatchAppendResult =
  | { readonly kind: 'committed'; readonly receipt: IMatchCommandReceipt }
  | {
      /** Someone else moved the stream. Nothing was written. */
      readonly kind: 'revision-conflict';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | {
      /** This exact command already committed. NOT an error. */
      readonly kind: 'duplicate-command';
      readonly receipt: IMatchCommandReceipt;
    }
  | {
      /** Same identity, different work. Never a silent overwrite. */
      readonly kind: 'integrity-conflict';
      readonly commandId: string;
      /**
       * Set when the id belongs to a command a rewind archived. The
       * command's history no longer exists, so a retry can never succeed.
       */
      readonly superseded?: true;
      /** The shared journal id is occupied outside the live match receipt. */
      readonly journalIdTaken?: true;
    }
  | {
      /** The offered events skip or repeat a revision. */
      readonly kind: 'non-contiguous';
      readonly expectedRevision: number;
      readonly offendingSequence: number;
    }
  | { readonly kind: 'empty-batch' };

/**
 * Fingerprint of what a command actually did.
 *
 * Covers the actor, the revision span, and every event's identity, type,
 * and payload digest — the things that make two batches the SAME work. A
 * retry reproduces all of them; a different command reusing the id does
 * not, which is what turns a silent overwrite into a typed refusal.
 */
export function matchCommandFingerprint(batch: IMatchCommandBatch): string {
  const parts = [
    'v2',
    batch.commandId,
    batch.actorId,
    String(batch.expectedRevision),
    ...batch.events.map(
      (event) =>
        `${event.sequence}:${event.id}:${event.type}:${eventPayloadDigest(event.payload)}`,
    ),
  ];
  return parts.join('|');
}

/**
 * Recognises receipts written before `v2` added payload integrity.
 *
 * Durable stores may retain old receipts over an upgrade. An identical retry
 * must remain idempotent instead of becoming a false integrity conflict, so
 * callers accept either persisted format while new receipts always use v2.
 */
export function matchesCommandFingerprint(
  storedFingerprint: string,
  batch: IMatchCommandBatch,
): boolean {
  return (
    storedFingerprint === matchCommandFingerprint(batch) ||
    storedFingerprint === legacyMatchCommandFingerprint(batch)
  );
}

/** Verify the event range read during recovery against its saved receipt. */
export function matchesReceiptEvents(
  receipt: IMatchCommandReceipt,
  events: IMatchCommandBatch['events'],
): boolean {
  const batch = {
    commandId: receipt.commandId,
    actorId: receipt.actorId,
    expectedRevision: receipt.firstRevision,
    events,
  };
  return (
    events.length === receipt.eventCount &&
    firstNonContiguousSequence(batch) === null &&
    matchesCommandFingerprint(receipt.fingerprint, batch)
  );
}

/**
 * Whether a live receipt and a retry describe the same client request.
 *
 * Only compared when both sides carry a request fingerprint. A receipt
 * written before the field existed, or a caller that does not compute
 * one, keeps the pre-existing batch-fingerprint identity so an identical
 * retry stays idempotent across the upgrade.
 */
export function matchesCommandRequest(
  stored: IMatchRequestIdentity,
  batch: IMatchCommandBatch,
): boolean {
  return (
    stored.servedBranchId === batch.servedBranchId &&
    (stored.intentFingerprint === undefined ||
      batch.intentFingerprint === undefined ||
      stored.intentFingerprint === batch.intentFingerprint)
  );
}

/**
 * Whether appending `batch` would reuse the id of a command a rewind
 * archived. Such a command belongs to a history that no longer exists,
 * so committing it again would write a second, different batch under an
 * id the journal already holds (the audit's 3/2 store/journal split).
 *
 * External commands are recognised by a request fingerprint on either
 * side. Generated ids that carry none (for example `evt:<first event id>`)
 * keep their old behaviour, because a rebuild may legitimately mint the
 * same id again on the replacement branch.
 */
export function reusesSupersededCommand(
  archived: Pick<IMatchCommandReceipt, 'intentFingerprint'> | undefined,
  batch: IMatchCommandBatch,
): boolean {
  return (
    archived !== undefined &&
    (batch.intentFingerprint !== undefined ||
      archived.intentFingerprint !== undefined)
  );
}

function legacyMatchCommandFingerprint(batch: IMatchCommandBatch): string {
  return [
    batch.commandId,
    batch.actorId,
    String(batch.expectedRevision),
    ...batch.events.map(
      (event) => `${event.sequence}:${event.id}:${event.type}`,
    ),
  ].join('|');
}

function eventPayloadDigest(payload: unknown): string {
  const serialized = JSON.stringify(payload);
  return createHash('sha256')
    .update(serialized ?? 'undefined')
    .digest('hex');
}

/**
 * Checks the offered events form an unbroken run from `expectedRevision`.
 *
 * Returns the offending sequence rather than a boolean so the caller can
 * say WHICH revision broke the run; "somewhere in this batch" is not
 * something an operator can act on.
 */
export function firstNonContiguousSequence(
  batch: IMatchCommandBatch,
): number | null {
  for (let index = 0; index < batch.events.length; index += 1) {
    const expected = batch.expectedRevision + index;
    const actual = batch.events[index]?.sequence;
    if (actual !== expected) {
      return actual ?? expected;
    }
  }
  return null;
}
