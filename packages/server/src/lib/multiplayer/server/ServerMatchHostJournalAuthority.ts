/**
 * DECIDE -> APPEND-AT-REVISION -> APPLY-COMMITTED-BATCH -> VERIFY -> PUBLISH.
 * Apply consumes the committed envelope; mismatch rebuilds from the journal.
 * Failures fold into one host-side recovery result.
 */

import type {
  IMatchCommandBatch,
  IMatchCommandReceipt,
} from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type { IJournalAuthorityPathResult } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { IDecideCommandBatchDeps } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { hasPublicationOutbox } from '@/lib/multiplayer/server/IMatchStore';
import {
  engineRefusal,
  intentRefusalMessage as errorMessage,
} from '@/lib/multiplayer/server/intentRefusal';
import * as matchJournalAuthority from '@/lib/multiplayer/server/matchJournalAuthority';
import { preflightMatchPublications } from '@/lib/multiplayer/server/MatchPublicationReadability';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { nowIso } from '@/types/multiplayer/Protocol';
import {
  prepareEventForSerialization,
  UnreadableStoredEventError,
} from '@/utils/gameplay/gameEvents/serialization';
import { itemAt } from '@/utils/indexed';

import type {
  IJournalAuthorityHostHandle,
  IServerMatchHostIntentContext,
} from './ServerMatchHostIntent';

import { exitForE2EFault } from './DurableMatchStore';
import {
  CommittedMatchMirrorError,
  matchesReceiptEvents,
} from './matchCommandBatch';
import { markMatchCompleted } from './matchCompletion';
import { orderReceiptMessage } from './orderStatus';
import {
  digestCommandPostState,
  type ICommandDecision,
} from './ServerMatchHostDecision';
import { stampIntentIdOnNewEvents } from './ServerMatchHostEvents';
import {
  adoptCommittedBatch,
  finishJournalCommand,
  journalPersistenceFailure,
} from './ServerMatchHostJournalApply';
import { resumePendingPublications } from './ServerMatchHostPublication';

/**
 * A failed send cannot undo adoption. Record the debt here, even when the
 * caller handles the exception and the host queue sees a normal return.
 */
async function publishAdopted<T>(
  journal: IJournalAuthorityHostHandle,
  commandId: string,
  publish: () => Promise<T>,
): Promise<T> {
  try {
    return await publish();
  } catch (error) {
    journal.deferPublication(commandId);
    throw error;
  }
}

/** Only after request identity has been checked, or for a server command. */
export async function resumeCommittedCommand(
  ctx: IServerMatchHostIntentContext,
  journal: IJournalAuthorityHostHandle,
  envelope: Pick<IIntent, 'playerId' | 'intentId'> &
    Partial<Pick<IIntent, 'intent'>>,
  prior: IMatchCommandReceipt,
): Promise<IJournalAuthorityPathResult> {
  const stored = await ctx.store.getEvents(ctx.matchId);
  const events = stored.filter(
    (event) =>
      event.sequence >= prior.firstRevision &&
      event.sequence <= prior.lastRevision,
  );
  if (
    prior.actorId !== envelope.playerId ||
    !matchesReceiptEvents(prior, events)
  )
    return journalPersistenceFailure(
      ctx,
      journal,
      envelope,
      'integrity-conflict',
    );
  // A receipt proves these facts committed. Resume their publication; never
  // offer legacy rows to the current write schema as a second append.
  let resumed: readonly IServerMessage[];
  try {
    for (const event of events)
      prepareEventForSerialization(event, 'match-broadcast');
    await preflightMatchPublications(ctx.matchId, ctx.store, stored, events);
    if (
      prior.expectedPostStateDigest != null &&
      digestCommandPostState(
        foldMatchSession(
          ctx.matchId,
          stored.filter((event) => event.sequence <= prior.lastRevision),
        ),
      ) !== prior.expectedPostStateDigest
    )
      return journalPersistenceFailure(
        ctx,
        journal,
        envelope,
        'integrity-conflict',
      );
    // Old receipts can prove the stored range but not the submitted work.
    // Never acknowledge an unverified payload or mask a corrupt range.
    if (
      envelope.intent !== undefined &&
      prior.intentFingerprint === undefined
    ) {
      const refusal = errorMessage(
        ctx,
        'DUPLICATE_INTENT',
        'legacy-command-id',
        envelope,
      );
      ctx.sendRefusal(refusal);
      return finishJournalCommand(journal, [refusal], null);
    }
    // A pending batch is either missing or present after a rebuild. In
    // either case only its own receipt can release the publication queue.
    const live = ctx.session.getSession().events;
    const missingTail = live.length < stored.length;
    const pending = journal.pendingCommandId;
    const needsAdoption = missingTail || pending !== undefined;
    if (
      live.length > stored.length ||
      (pending !== undefined && pending !== prior.commandId) ||
      (needsAdoption &&
        ((missingTail && live.length !== prior.firstRevision) ||
          prior.lastRevision + 1 !== stored.length ||
          prior.expectedPostStateDigest == null ||
          live.some((event, index) => event.id !== itemAt(stored, index).id)))
    )
      return journalPersistenceFailure(
        ctx,
        journal,
        envelope,
        'inconsistent-live-head',
      );
    // A previous append may have committed its receipt before journal mirroring
    // failed. Let the store's recovery owner heal that gap without re-appending.
    try {
      const recovered = await ctx.store.recoverJournalBatches?.(
        ctx.matchId,
        ctx.servedBranchId,
      );
      if (recovered?.kind === 'blocked')
        return journalPersistenceFailure(
          ctx,
          journal,
          envelope,
          recovered.reason,
          {
            commandId: prior.commandId,
            missingTail,
            retryable: recovered.retryable === true,
          },
        );
    } catch (error) {
      return journalPersistenceFailure(
        ctx,
        journal,
        envelope,
        error instanceof Error ? error.message : 'journal recovery failed',
        error instanceof CommittedMatchMirrorError
          ? {
              commandId: prior.commandId,
              missingTail,
              retryable: error.retryable,
            }
          : undefined,
      );
    }
    if (needsAdoption && prior.expectedPostStateDigest != null) {
      const failure = await adoptCommittedBatch(ctx, journal, envelope, {
        receipt: prior,
        events,
        expectedDigest: prior.expectedPostStateDigest,
        alreadyApplied: !missingTail,
      });
      if (failure !== null) return failure;
    }
    resumed = await publishAdopted(journal, prior.commandId, async () => {
      const published = hasPublicationOutbox(ctx.store)
        ? await resumePendingPublications({
            matchId: ctx.matchId,
            publications: ctx.store,
            broadcastEvent: ctx.broadcastUndeliveredEvent ?? ctx.broadcastEvent,
          })
        : [];
      await markMatchCompleted(ctx.store, ctx.matchId, events);
      await journal.publishDurableCombatOutcome();
      return published;
    });
  } catch (error) {
    if (!(error instanceof UnreadableStoredEventError)) throw error;
    const refusal = errorMessage(
      ctx,
      'INTERNAL_ERROR',
      error.message,
      envelope,
    );
    ctx.sendRefusal(refusal);
    return finishJournalCommand(journal, [refusal], null);
  }
  // Returning the resumed publications does not reach the socket when the
  // outbox was drained before the disconnect. A receipt is private even if
  // fog removes every matching event from this viewer's replay.
  if (prior.intentFingerprint !== undefined) {
    ctx.sendRefusal(
      orderReceiptMessage(
        ctx.matchId,
        prior.commandId,
        events,
        ctx.session.getSession().config,
      ),
    );
  }
  return finishJournalCommand(journal, resumed, null);
}

export async function commitJournalAuthorityCommand(
  ctx: IServerMatchHostIntentContext,
  envelope: Pick<IIntent, 'playerId' | 'intentId'> &
    Partial<Pick<IIntent, 'intent'>>,
  decide: (deps: IDecideCommandBatchDeps) => ICommandDecision,
  intentFingerprint?: string,
  beforeCommit?: () => undefined,
): Promise<IJournalAuthorityPathResult> {
  const journal = ctx.journalAuthority;
  if (journal == null) {
    throw new Error('journal-authority path invoked without a journal');
  }
  const appendCommandBatch = ctx.store.appendCommandBatch;
  if (appendCommandBatch == null) {
    return journalPersistenceFailure(
      ctx,
      journal,
      envelope,
      'appendCommandBatch unavailable',
    );
  }

  // Human requests went through admitMatchIntent before the current phase
  // gates. Generated opponent commands retain their own idempotency check.
  if (
    intentFingerprint === undefined &&
    envelope.intentId != null &&
    ctx.store.getCommandReceipt != null
  ) {
    const prior = await ctx.store.getCommandReceipt(
      ctx.matchId,
      envelope.intentId,
    );
    if (prior != null) {
      return resumeCommittedCommand(ctx, journal, envelope, prior);
    }
  }

  // No new decision, including an automated move, may run on the old
  // projection while the next batch is already durable.
  if (journal.pendingCommandId !== undefined)
    return journalPersistenceFailure(
      ctx,
      journal,
      envelope,
      'journal-publication-pending',
    );

  if (journal.beforeDecision) {
    try {
      await journal.beforeDecision();
    } catch {
      return journalPersistenceFailure(
        ctx,
        journal,
        envelope,
        'journal-publication-pending',
      );
    }
  }

  const rollbackDice = ctx.installFreshCapture();
  // Keep the same trusted source when adopting the committed command or
  // rebuilding a divergent projection. The match's opening seed is public.
  const hostDeps = { ...journal.decideDeps, d6Roller: journal.d6 };
  let decided;
  try {
    decided = decide(hostDeps);
  } catch (e) {
    if (typeof rollbackDice === 'function') rollbackDice();
    const err = errorMessage(ctx, 'INVALID_INTENT', engineRefusal(e), envelope);
    ctx.sendRefusal(err);
    return finishJournalCommand(journal, [err], null);
  }

  let events = stampIntentIdOnNewEvents(envelope.intentId, decided.events);
  try {
    events = events.map((event) =>
      prepareEventForSerialization(event, 'match-broadcast'),
    );
    await preflightMatchPublications(
      ctx.matchId,
      ctx.store,
      [...ctx.session.getSession().events, ...events],
      events,
    );
  } catch (error) {
    if (!(error instanceof UnreadableStoredEventError)) throw error;
    if (typeof rollbackDice === 'function') rollbackDice();
    const refusal = errorMessage(
      ctx,
      'INTERNAL_ERROR',
      error.message,
      envelope,
    );
    ctx.sendRefusal(refusal);
    return finishJournalCommand(journal, [refusal], null);
  }
  if (events.length === 0) {
    if (typeof rollbackDice === 'function') rollbackDice();
    return finishJournalCommand(journal, [], null);
  }

  const expectedRevision = itemAt(events, 0).sequence;
  const commandId =
    envelope.intentId ?? `match-cmd:${ctx.matchId}:${expectedRevision}`;

  let result;
  try {
    const batch: IMatchCommandBatch = {
      commandId,
      actorId: envelope.playerId,
      ...(intentFingerprint === undefined ? {} : { intentFingerprint }),
      ...(ctx.servedBranchId == null
        ? {}
        : { servedBranchId: ctx.servedBranchId }),
      expectedRevision,
      events,
      expectedPostStateDigest: decided.postStateDigest,
      journalAuthorityCommand: true,
      ...(decided.terminalOutcome
        ? {
            combatOutcome: {
              outcomeId: ctx.matchId,
              outcomeVersion: decided.terminalOutcome.version,
              outcome: decided.terminalOutcome,
            },
          }
        : {}),
    };
    result = beforeCommit
      ? await appendCommandBatch(ctx.matchId, batch, beforeCommit)
      : await appendCommandBatch(ctx.matchId, batch);
  } catch (e) {
    const reason = e instanceof Error ? e.message : 'Store append failed';
    // Only the store can distinguish a failed transaction from a failed
    // mirror. In the latter case, verify the receipt on the next attempt.
    return journalPersistenceFailure(
      ctx,
      journal,
      envelope,
      reason,
      e instanceof CommittedMatchMirrorError
        ? { commandId, missingTail: true, retryable: e.retryable }
        : undefined,
    );
  }

  if (result.kind === 'revision-conflict') {
    const err = errorMessage(
      ctx,
      'STORE_FAILURE',
      'sequence-conflict',
      envelope,
    );
    ctx.sendRefusal(err);
    return finishJournalCommand(journal, [err], {
      kind: 'revision-conflict',
      expectedRevision: result.expectedRevision,
      actualRevision: result.actualRevision,
    });
  }
  if (
    result.kind === 'integrity-conflict' &&
    (result.superseded || result.journalIdTaken)
  ) {
    if (typeof rollbackDice === 'function') rollbackDice();
    const err = errorMessage(
      ctx,
      result.superseded ? 'STALE_BRANCH' : 'INVALID_INTENT',
      result.superseded ? 'superseded-command' : 'intent-identity-conflict',
      envelope,
    );
    ctx.sendRefusal(err);
    return finishJournalCommand(journal, [err], null);
  }
  if (result.kind === 'duplicate-command') {
    if (typeof rollbackDice === 'function') rollbackDice();
    return resumeCommittedCommand(ctx, journal, envelope, result.receipt);
  }
  if (result.kind !== 'committed') {
    return journalPersistenceFailure(ctx, journal, envelope, result.kind);
  }

  // E2E-06's armed boundary, as on the legacy path: the batch is durable and
  // nothing has been sent.
  exitForE2EFault('process-exit-after-commit', ctx.matchId);

  const failure = await adoptCommittedBatch(ctx, journal, envelope, {
    receipt: result.receipt,
    events,
    expectedDigest:
      result.receipt.expectedPostStateDigest ?? decided.postStateDigest,
  });
  if (failure !== null) return failure;

  return publishAdopted(journal, commandId, async () => {
    await markMatchCompleted(ctx.store, ctx.matchId, events);
    if (matchJournalAuthority._shouldSkipPublishForTests()) {
      return finishJournalCommand(journal, [], null);
    }

    const messages: IServerMessage[] = [];
    for (const event of events) {
      const envelopeOut = {
        kind: 'Event' as const,
        matchId: ctx.matchId,
        ts: nowIso(),
        event,
      };
      await ctx.broadcastEvent(envelopeOut);
      messages.push(envelopeOut);
    }
    if (hasPublicationOutbox(ctx.store) && events.length > 0) {
      await ctx.store.markPublicationsPublished(
        ctx.matchId,
        events.map((event) => event.sequence),
      );
    }
    // The journal path never asks the engine-primary publisher to inspect its
    // constructor session: `replaceSession` above made that session stale.
    // The durable row is the authority boundary and is the only source for the
    // notification, both here and after recovery.
    await journal.publishDurableCombatOutcome();
    return finishJournalCommand(journal, messages, null);
  });
}
