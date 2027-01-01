/** Battles begun before the command journal still commit whole orders.
 * Staging keeps the dice, live session and campaign result together until
 * storage accepts the order. A delivery failure after that point is a retry. */
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { hasCombatOutcomeOutbox } from '@/lib/multiplayer/server/IMatchStore';
import {
  engineRefusal,
  intentRefusalMessage,
  rejectAuditedIntent,
} from '@/lib/multiplayer/server/intentRefusal';
import { preflightMatchPublications } from '@/lib/multiplayer/server/MatchPublicationReadability';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import {
  prepareEventForSerialization,
  UnreadableStoredEventError,
} from '@/utils/gameplay/gameEvents/serialization';

import type { IServerMatchHostIntentContext } from './ServerMatchHostIntent';

import {
  requireIntentProgress,
  terminalOutcomeFields,
} from './matchCommandBatch';
import { markMatchCompleted } from './matchCompletion';
import { stampIntentIdOnNewEvents } from './ServerMatchHostEvents';
import {
  commitForPublication,
  outboxCommitDeps,
  publishAdopted,
} from './ServerMatchHostPublication';

class OrderNotAdopted extends Error {
  constructor(readonly messages: readonly IServerMessage[]) {
    super('Order was refused or already stored');
  }
}

export async function commitLegacyCommand(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
  command: () => void,
  viewer?: IAuthorizedViewer,
  intentFingerprint?: string,
): Promise<readonly IServerMessage[]> {
  const rollbackDice = ctx.installFreshCapture();
  const { session, store, matchId } = ctx;
  let publish!: () => Promise<readonly IServerMessage[]>;
  let close = false;
  let saving = false;
  try {
    await session.withValidatedCommand(
      command,
      async (produced) => {
        requireIntentProgress(produced);
        // Include facts appended before this dispatch, such as domain locks.
        const events = stampIntentIdOnNewEvents(
          envelope.intentId,
          ctx.stampRollsOnNewEvents(ctx.peekNewEvents()),
        ).map((event) =>
          prepareEventForSerialization(event, 'match-broadcast'),
        );
        const staged = session.getSession();
        await preflightMatchPublications(matchId, store, staged.events, events);
        const outbox = outboxCommitDeps(
          store,
          matchId,
          envelope,
          events,
          intentFingerprint,
        );
        const terminal =
          staged.currentState.status === GameStatus.Completed &&
          outbox.commitBatch &&
          hasCombatOutcomeOutbox(store) &&
          ctx.durableOutcome;
        const commitBatch =
          terminal && outbox.commitBatch
            ? {
                ...outbox.commitBatch,
                ...terminalOutcomeFields(matchId, session.getOutcome()),
              }
            : outbox.commitBatch;
        saving = true;
        const saved = await commitForPublication({
          session,
          matchId,
          events,
          intentId: envelope.intentId,
          intent: envelope.intent,
          appendEvent: (event) => store.appendEvent(matchId, event),
          sendRefusal: ctx.sendRefusal,
          broadcastEvent: ctx.broadcastEvent,
          broadcastUndeliveredEvent: ctx.broadcastUndeliveredEvent,
          closeMatch: async () => {
            close = true;
          },
          publications: outbox.publications,
          commitBatch,
        });
        // A duplicate is already durable. Never install a second decision.
        if (!('publish' in saved)) throw new OrderNotAdopted(saved.messages);
        if (terminal) terminal.claim();
        publish = () =>
          publishAdopted(ctx, commitBatch?.commandId, async () => {
            const { messages } = await saved.publish();
            await markMatchCompleted(store, matchId, events);
            if (terminal) await terminal.publish();
            else ctx.tryPublishOutcome();
            return messages;
          });
      },
      'host',
    );
  } catch (e) {
    if (typeof rollbackDice === 'function') rollbackDice();
    if (close) await ctx.closeMatch();
    if (e instanceof OrderNotAdopted) return e.messages;
    if (saving) throw e;
    const code =
      e instanceof UnreadableStoredEventError
        ? 'INTERNAL_ERROR'
        : 'INVALID_INTENT';
    if (viewer)
      return rejectAuditedIntent(ctx, envelope, viewer, code, engineRefusal(e));
    const refusal = intentRefusalMessage(ctx, code, engineRefusal(e), envelope);
    ctx.sendRefusal(refusal);
    return [refusal];
  }

  ctx.drainNewEvents();
  if (envelope.intentId != null) ctx.acceptedIntents.record(envelope.intentId);
  return publish();
}
