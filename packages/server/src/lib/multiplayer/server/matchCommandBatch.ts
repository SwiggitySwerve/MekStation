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
 */

import { createHash } from 'node:crypto';

import type {
  IMatchRequestIdentity,
  IMatchCommandBatch,
  IMatchCommandReceipt,
  MatchBatchAppendResult,
} from '@/lib/multiplayer/server/matchCommandBatchTypes';

import { itemAt } from '@/utils/indexed';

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

/**
 * The refusal for a batch that is empty or not one unbroken run of
 * revisions, or null. Both stores ask this before writing anything.
 */
export function rejectMalformedBatch(
  batch: IMatchCommandBatch,
): MatchBatchAppendResult | null {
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
  return null;
}

/** The receipt a committed, non-empty batch leaves. */
export function buildCommandReceipt(
  matchId: string,
  batch: IMatchCommandBatch,
  committedAt: string,
): IMatchCommandReceipt {
  return {
    commandId: batch.commandId,
    actorId: batch.actorId,
    matchId,
    firstRevision: itemAt(batch.events, 0).sequence,
    lastRevision: itemAt(batch.events, batch.events.length - 1).sequence,
    eventCount: batch.events.length,
    fingerprint: matchCommandFingerprint(batch),
    expectedPostStateDigest: batch.expectedPostStateDigest ?? null,
    committedAt,
    ...commandRequestFields(batch),
  };
}
