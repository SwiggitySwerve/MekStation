import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type {
  IJournalAuthorityPathResult,
  JournalAuthorityRecovery,
} from '@/lib/multiplayer/server/matchJournalAuthority';
/**
 * Apply a verified batch to the live host and record the outcome of the
 * journal path. Both fresh decisions and resumed receipts use these steps.
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import {
  committedOrderPendingMessage,
  intentRefusalMessage as errorMessage,
} from '@/lib/multiplayer/server/intentRefusal';
import * as matchJournalAuthority from '@/lib/multiplayer/server/matchJournalAuthority';

import type { ICommandDecision } from './ServerMatchHostDecision';
import type {
  IJournalAuthorityHostHandle,
  IServerMatchHostIntentContext,
} from './ServerMatchHostIntent';

import { matchesReceiptEvents } from './matchCommandBatch';
import { digestCommandPostState } from './ServerMatchHostDecision';

export function finishJournalCommand(
  journal: IJournalAuthorityHostHandle,
  messages: readonly IServerMessage[],
  recovery: JournalAuthorityRecovery | null,
): IJournalAuthorityPathResult {
  journal.recordRecovery(recovery);
  return { messages, recovery };
}

export function journalPersistenceFailure(
  ctx: IServerMatchHostIntentContext,
  journal: IJournalAuthorityHostHandle,
  envelope: Pick<IIntent, 'playerId' | 'intentId'>,
  reason: string,
  committed?: {
    readonly commandId: string;
    readonly missingTail: boolean;
    readonly retryable: boolean;
  },
): IJournalAuthorityPathResult {
  const err =
    committed && envelope.intentId
      ? committedOrderPendingMessage(
          ctx.matchId,
          envelope.intentId,
          reason,
          committed.retryable,
        )
      : errorMessage(ctx.matchId, 'STORE_FAILURE', reason, envelope.intentId);
  ctx.sendRefusal(err);
  return finishJournalCommand(
    journal,
    [err],
    committed?.missingTail
      ? { kind: 'mirror-pending', commandId: committed.commandId, reason }
      : { kind: 'persistence-failure', reason },
  );
}

interface ICommittedProjection {
  readonly receipt: IMatchCommandReceipt;
  readonly events: ICommandDecision['events'];
  readonly expectedDigest: string;
  /** A prior attempt rebuilt the host but withheld the publication. */
  readonly alreadyApplied?: boolean;
}

/** Fold a new batch once. A verified rebuild only needs its cursor restored. */
export async function adoptCommittedBatch(
  ctx: IServerMatchHostIntentContext,
  journal: IJournalAuthorityHostHandle,
  envelope: Pick<IIntent, 'intentId'>,
  { receipt, events, expectedDigest, alreadyApplied }: ICommittedProjection,
): Promise<IJournalAuthorityPathResult | null> {
  const hostDeps = { ...journal.decideDeps, d6Roller: journal.d6 };
  const appliedSession = alreadyApplied
    ? ctx.session
    : matchJournalAuthority.applyCommittedEvents(ctx.session, events, hostDeps);
  const lastSequence = events[events.length - 1].sequence;
  const appliedDigest = digestCommandPostState(appliedSession.getSession());
  if (
    !matchJournalAuthority.verifyAppliedDigest(appliedDigest, expectedDigest)
  ) {
    // Keep the outbox pending even if rehydration repairs the projection.
    // The next queued request must verify this receipt before publication.
    journal.markDivergence(receipt.commandId);
    const journalEvents = await ctx.store.getEvents(ctx.matchId);
    // The state digest omits delivery metadata such as the order stamp.
    const replacement =
      journalEvents.length === lastSequence + 1 &&
      matchesReceiptEvents(receipt, journalEvents.slice(receipt.firstRevision))
        ? matchJournalAuthority.hydrateJournalAuthoritySession(
            ctx.matchId,
            journalEvents,
            hostDeps,
          )
        : null;
    const rebuilt =
      replacement !== null &&
      matchJournalAuthority.verifyAppliedDigest(
        digestCommandPostState(replacement.getSession()),
        expectedDigest,
      );
    if (rebuilt) journal.replaceSession(replacement);
    const err = errorMessage(
      ctx.matchId,
      'INTERNAL_ERROR',
      'projection-divergence',
      envelope.intentId,
    );
    ctx.sendRefusal(err);
    return finishJournalCommand(journal, [err], {
      kind: 'digest-divergence',
      expectedDigest,
      appliedDigest,
      rebuilt,
    });
  }

  journal.replaceSession(appliedSession);
  journal.setLastBroadcastSeq(lastSequence);
  if (envelope.intentId != null) ctx.acceptedIntents.record(envelope.intentId);
  return null;
}
