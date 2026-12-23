/**
 * The D10 command -> append pipeline for one campaign batch, extracted
 * from `CampaignMatchHost` (umbrella 8.4 follow-on; finding #40).
 *
 * WHY IT MOVED. Enforcing the host's single-writer property added a lock
 * and six door acquisitions to `CampaignMatchHost`, which pushed the file
 * past its line budget. This block is the natural thing to lift: it is
 * one coherent operation with a beginning and an end, it already had its
 * own contract, and it has a sibling precedent in
 * `CampaignMatchHostOutcomeInbox`, which lifted the outcome-inbox commit
 * the same way. Nothing about the ordering changed in the move.
 *
 * THE ORDERING IS THE POINT, and none of it survives rearranging:
 *
 * 1. Stamp one contiguous sequence run from the current head.
 * 2. Derive the expected post-state on a SCRATCH projection, so the live
 *    state is untouched until the batch is durably committed.
 * 3. Append the batch and that digest atomically.
 * 4. Re-apply the COMMITTED batch to the live projection and compare
 *    digests - verify-after-apply. Inequality means the projection can no
 *    longer be trusted, so nothing is published, the projection is
 *    rebuilt from the journal, and the committed batch is left alone.
 * 5. Only then fan out to subscribers.
 *
 * The host reaches this only while holding its write lock; the caller's
 * `commitEvents` asserts that before delegating here.
 */

import type {
  CampaignControlledBatchResult,
  ICampaignAppendControls,
  ICampaignAppendRefusal,
  ICampaignCommandBatchInput,
} from '@/lib/campaign/sync/ICampaignEventStore';
import type { ICampaignIntentCommandIdentity } from '@/lib/multiplayer/server/campaignIntentIdentity';
import type { UnsequencedCampaignEvent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type {
  CampaignIntentResult,
  ICampaignAuthoritativeState,
  ICampaignEvent,
  ICampaignHeadRef,
} from '@/types/campaign/CampaignSync';

import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { CampaignProjectionDivergenceError } from '@/lib/campaign/sync/ICampaignEventStore';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { CampaignIntentIdentityConflictError } from '@/lib/multiplayer/server/campaignIntentIdentity';
import { campaignStaleHeadRefusal } from '@/types/campaign/CampaignSync';

/**
 * The host state this commit reads and moves, passed explicitly.
 *
 * Explicit rather than a handle to the host itself: the pipeline touches
 * exactly these five things, and naming them is what stops a later edit
 * from quietly reaching for a sixth.
 */
/**
 * What one commit did. A lost race is a RESULT, not an exception: the
 * throw it replaces escaped the host's doors and reached the socket
 * dispatch catch, which closed a connection over something recoverable.
 */
export type CampaignCommitOutcome =
  | { readonly kind: 'committed'; readonly events: readonly ICampaignEvent[] }
  | { readonly kind: 'lost-race'; readonly head: ICampaignHeadRef }
  /** P2CG1B prewrite refusal: nothing was written. */
  | { readonly kind: 'refused'; readonly refusal: ICampaignAppendRefusal }
  /**
   * The append threw: durability unknown until the owner reads the command
   * back. Not a refusal; nothing was applied or published.
   */
  | {
      readonly kind: 'commit-uncertain';
      readonly commandId: string;
      readonly error: unknown;
    }
  /** Durable, then a later step failed: never compensated or retried; errors kept in order. */
  | {
      readonly kind: 'committed-unsettled';
      /** Null only when no single client command identity exists. */
      readonly commandId: string | null;
      readonly events: readonly ICampaignEvent[];
      readonly errors: readonly unknown[];
    };

/** P2CG1B: append controls plus one cleanup after the lock is released. */
export interface ICampaignCommitControls extends ICampaignAppendControls {
  readonly afterRelease?: () => void;
}

/**
 * One commit outcome as one door's answer.
 *
 * Folded because all four committing doors said exactly this, and four
 * copies is four chances for one of them to drop the head. Failures
 * rethrow as they always did; only the controlled door can be refused.
 */
export function resultOfCommit(
  outcome: CampaignCommitOutcome,
): CampaignIntentResult {
  switch (outcome.kind) {
    case 'committed':
      return { ok: true, events: outcome.events };
    case 'lost-race':
      return campaignStaleHeadRefusal(outcome.head);
    default:
      return throwCommitFailure(outcome);
  }
}

/** Rethrow a failed commit's original error(s); typed so no arm is dropped. */
export function throwCommitFailure(
  outcome: Exclude<
    CampaignCommitOutcome,
    { readonly kind: 'committed' | 'lost-race' }
  >,
): never {
  if (outcome.kind === 'refused') {
    throw new Error(`Uncontrolled door refused: ${outcome.refusal.reason}`);
  }
  if (outcome.kind === 'commit-uncertain') throw outcome.error;
  throw outcome.errors.length === 1
    ? outcome.errors[0]
    : new AggregateError(outcome.errors, 'Committed batch did not settle');
}

export interface ICampaignBatchCommitHost {
  readonly campaignId: string;
  /** The sequence the next event should carry. */
  readonly nextSequence: () => Promise<number>;
  readonly readState: () => ICampaignAuthoritativeState;
  readonly writeState: (state: ICampaignAuthoritativeState) => void;
  /** Replay the durable log after a divergence. */
  readonly rebuildState: () => Promise<ICampaignAuthoritativeState>;
  /** Record that a divergence happened; diagnostic, never cleared. */
  readonly markDivergence: () => void;
  /** Fan one committed event out to every subscriber. */
  readonly publish: (event: ICampaignEvent) => void;
}

/**
 * The non-batch fallback: stamp, append, apply and publish one event at
 * a time, for a store with no `appendCommandBatch`.
 *
 * Lifted out of `CampaignMatchHost` for the reason the batch pipeline
 * above was: the reconcile batch door (finding #78) needed room, and
 * this loop is a coherent block whose contract was already named.
 * Nothing about the ordering changed in the move - the append still
 * happens BEFORE the projection moves, so a sequence collision rejects
 * with the host's state untouched rather than half-applied.
 */
export async function commitCampaignEventsInSequence(
  host: ICampaignBatchCommitHost,
  append: (event: ICampaignEvent) => Promise<void>,
  events: readonly UnsequencedCampaignEvent[],
): Promise<CampaignCommitOutcome> {
  const committed: ICampaignEvent[] = [];
  for (const unsequenced of events) {
    // Awaited per event so two events in one call get consecutive numbers.
    const sequence = await host.nextSequence();
    const event = sequenceCampaignEvent(unsequenced, sequence);
    await append(event);
    // Advance through the SHARED reducer - the same function the guest
    // mirror uses, so host and guest can never drift.
    host.writeState(applyCampaignEvent(host.readState(), event));
    host.publish(event);
    committed.push(event);
  }
  return { kind: 'committed', events: committed };
}

/** A rules-bearing checkpoint has the revision of its own assigned event.
 * Keep prior snapshots without rules byte-compatible.
 * @spec openspec/specs/campaign-authority/spec.md */
function sequenceCampaignEvent(
  event: UnsequencedCampaignEvent,
  sequence: number,
): ICampaignEvent {
  if (
    event.type === 'CampaignSnapshotPublished' &&
    event.payload.state.houseRules !== undefined
  ) {
    return freezeCampaignEvent({
      ...event,
      sequence,
      payload: { ...event.payload, revision: sequence },
    });
  }
  return freezeCampaignEvent({ ...event, sequence } as ICampaignEvent);
}

/**
 * Commit one command's whole event batch atomically, verify the applied
 * projection, and publish only on success.
 */
export async function commitCampaignEventBatch(
  host: ICampaignBatchCommitHost,
  events: readonly UnsequencedCampaignEvent[],
  appendCommandBatch: (
    campaignId: string,
    input: ICampaignCommandBatchInput,
  ) => Promise<CampaignControlledBatchResult>,
  identity?: ICampaignIntentCommandIdentity,
): Promise<CampaignCommitOutcome> {
  const base = await host.nextSequence();
  const sequenced = events.map((unsequenced, index) =>
    sequenceCampaignEvent(unsequenced, base + index),
  );
  // Scratch projection - the live state is untouched until the batch is
  // durably committed.
  let expected = host.readState();
  for (const event of sequenced) {
    expected = applyCampaignEvent(expected, event);
  }
  const expectedDigest = computeCampaignStateDigest(expected);
  const firstEvent = sequenced[0];
  // A supplied client identity is namespaced by campaign so its derived
  // journal event ids cannot collide in the journal's global id space.
  // The sequence fallback is for server events or legacy callers without
  // an intent id; it never dedupes by design because no retry identity was
  // offered.
  const commandId =
    identity?.commandId ?? `campaign-cmd:${host.campaignId}:${base}`;
  const append = appendCommandBatch(host.campaignId, {
    commandId,
    intentFingerprint: identity?.intentFingerprint,
    // An ApplyGmIntervention's id, for the saved-record rewrite's history.
    ...(identity?.gmInterventionId === undefined
      ? {}
      : { gmInterventionId: identity.gmInterventionId }),
    // A journey's destination, for the rewrite's owed work.
    ...(identity?.travelToSystemId === undefined
      ? {}
      : { travelToSystemId: identity.travelToSystemId }),
    events: sequenced,
    expectedPostStateDigest: expectedDigest,
    // Same number toJournalBatch already used when the field was absent:
    // the first event's sequence. Named here so the port can carry it.
    ...(firstEvent === undefined
      ? {}
      : { expectedRevision: firstEvent.sequence }),
  });
  let result: CampaignControlledBatchResult;
  try {
    result = await append;
  } catch (error) {
    return { kind: 'commit-uncertain', commandId, error };
  }
  if (result.kind === 'refused') return { kind: 'refused', refusal: result };
  if (result.kind === 'duplicate-command') {
    return { kind: 'committed', events: result.receipt.events };
  }
  if (result.kind === 'command-identity-conflict') {
    throw new CampaignIntentIdentityConflictError(result.commandId);
  }
  if (result.kind !== 'committed') {
    // With the write lock held this host cannot race ITSELF, so reaching
    // here means another writer moved the head - a second host instance,
    // or the HTTP command route. That is not fatal and not the client's
    // fault, so it is answered rather than thrown: the throw used to
    // escape `applyHostIntent` and close the GM's socket.
    //
    // The revision comes from the FAILED append, never from the read
    // above: something committed in between, so the replayed number is
    // already history. For a campaign stream the next sequence and the
    // revision are the same value (sequence N lives at revision N + 1),
    // so this needs the right source, not a conversion.
    return {
      kind: 'lost-race',
      head: {
        branchId: ROOT_EVENT_BRANCH_ID,
        // Re-read, not carried. `base` is the pre-race number and is
        // already history; and the store contract's conflict arm is
        // structural, carrying no sequence of its own, so asking the
        // stream again is the only answer that holds on every adapter.
        revision: await host.nextSequence(),
      },
    };
  }
  // Known commit: every later step is drained; no failure hides another.
  const errors: unknown[] = [];
  if (result.notificationError) errors.push(result.notificationError.error);
  // Verify-after-apply: re-apply the COMMITTED batch to the live
  // projection and compare digests. Inequality means the projection can
  // no longer be trusted (nondeterministic reducer, concurrent
  // mutation): publish no success, rebuild from the journal, keep the
  // committed batch untouched.
  let applied = host.readState();
  for (const event of sequenced) {
    applied = applyCampaignEvent(applied, event);
  }
  const appliedDigest = computeCampaignStateDigest(applied);
  if (appliedDigest !== expectedDigest) {
    host.markDivergence();
    errors.push(
      new CampaignProjectionDivergenceError(
        host.campaignId,
        expectedDigest,
        appliedDigest,
      ),
    );
    try {
      host.writeState(await host.rebuildState());
    } catch (error) {
      errors.push(error);
    }
  } else {
    host.writeState(applied);
    for (const event of sequenced) {
      try {
        host.publish(event);
      } catch (error) {
        errors.push(error);
      }
    }
  }
  return errors.length === 0
    ? { kind: 'committed', events: sequenced }
    : { kind: 'committed-unsettled', commandId, events: sequenced, errors };
}
