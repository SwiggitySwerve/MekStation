import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { ViewerDeliveryCursors } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import type { RollCapture } from '@/lib/multiplayer/server/RollCapture';
import type { ServerMatchBroadcaster } from '@/lib/multiplayer/server/ServerMatchBroadcaster';
import type { ServerMatchSocketLifecycle } from '@/lib/multiplayer/server/ServerMatchSocketLifecycle';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IEventMessage } from '@/types/multiplayer/Protocol';

import {
  mintVerifiedPrincipal,
  type AuthorizedViewerResolver,
  type IAuthorizedViewer,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { refuseFogSocket } from '@/lib/multiplayer/server/fogMatchAdmission';
import { readReadableRevealedDeclarations } from '@/lib/multiplayer/server/MatchPublicationReadability';
import { createMatchWireSealedChoiceAudienceContext } from '@/lib/multiplayer/server/projection/MatchWireSealedChoices';
import { MATCH_WIRE_PUBLICATION_BOUNDARY } from '@/lib/multiplayer/server/projection/ViewerPublicationBoundary';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import type { IMatchSocket } from './ServerMatchSocketTypes';

import { throwForPostCommitSendFault } from './DurableMatchStore';
import {
  fogAccess,
  fullRecordConfig,
  leadsMatch,
  type FogFrames,
} from './fogFrames';
import { closeUnprojectableSocket } from './ServerMatchHostReplay';

export function stampRollsOnNewEvents(
  capture: RollCapture,
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const captured = capture.drain();
  if (captured.length === 0 || events.length === 0) {
    return events;
  }
  const stamped: IGameEvent[] = [];
  let attached = false;
  for (const evt of events) {
    if (!attached) {
      const newPayload = {
        ...(evt.payload as Record<string, unknown>),
        rolls: captured,
      };
      stamped.push({
        ...evt,
        payload: newPayload as IGameEvent['payload'],
      });
      attached = true;
    } else {
      stamped.push(evt);
    }
  }
  return stamped;
}

/**
 * Stamp an accepted intent's `intentId` onto the first of the events it
 * produced. Per `harden-multiplayer-transport` design D7, persisting
 * the id alongside the event log is what lets the recovery routine
 * reconstruct the `AcceptedIntentTracker` after a server restart — a
 * previously-accepted intent re-sent post-restart is still rejected as
 * a duplicate. The id rides in the event payload (same first-event
 * attribution strategy as roll stamping); only the first event carries
 * it to keep the log compact.
 */
export function stampIntentIdOnNewEvents(
  intentId: string | undefined,
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const [first, ...rest] = events;
  if (!intentId || !first) {
    return events;
  }
  const newPayload = {
    ...(first.payload as Record<string, unknown>),
    intentId,
  };
  return [{ ...first, payload: newPayload as IGameEvent['payload'] }, ...rest];
}

export async function persistInitialEvents(ctx: {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly events: readonly IGameEvent[];
  readonly setLastBroadcastSeq: (sequence: number) => void;
}): Promise<void> {
  const events = ctx.events.map((event) =>
    prepareEventForSerialization(event, 'match-broadcast'),
  );
  // The first refused append rejects the whole save: a log missing
  // GameCreated, or holding GameStarted behind a gap, is not a match.
  for (const evt of events) {
    await ctx.store.appendEvent(ctx.matchId, evt);
    ctx.setLastBroadcastSeq(evt.sequence);
  }
  // Seed the journal from the SAME opening log the store just took
  // (task 1.7 preparation, S7-a). Reached only when every event landed:
  // a head installed over a partial log would claim events the store
  // does not hold. A store with no journal does not offer the
  // capability, and the store's own mode gate decides whether a seed is
  // mirrored, so this call is inert at the shipped cutover mode.
  if (ctx.store.seedJournalFromInitialEvents) {
    await ctx.store.seedJournalFromInitialEvents(ctx.matchId, events);
  }
}

/**
 * Broadcast one live game event through the publication boundary.
 * Each attached socket is resolved to its admitted viewer (cached by
 * playerId so a player with two sockets is looked up once). Delivery
 * numbering follows the same rule: one assign per player per frame,
 * reused by every additional socket of that player in this broadcast.
 * The catalog decides every admitted viewer's audience. Sealed tactical
 * declarations bypass fog's independent actor-only classifier so the
 * catalog remains their one authority; an unadmitted socket receives
 * nothing.
 */
export async function broadcastEvent(
  ctx: IBroadcastEventContext,
): Promise<void> {
  await broadcastEventInMode(ctx, false);
}

/**
 * The publication-outbox drain's broadcast (umbrella 7.1). Identical to
 * `broadcastEvent` except every send runs in undelivered-only mode: a
 * viewer whose delivery cursor already records this authority sequence
 * is skipped instead of being assigned a second, fresh delivery number.
 * That is what lets a restart drain re-offer a frame at-least-once
 * without shifting the cursor of anyone who already applied it.
 */
export async function broadcastUndeliveredEvent(
  ctx: IBroadcastEventContext,
): Promise<void> {
  await broadcastEventInMode(ctx, true);
}

export interface IBroadcastEventContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly session: InteractiveSession;
  readonly lifecycle: ServerMatchSocketLifecycle;
  readonly broadcaster: ServerMatchBroadcaster;
  readonly fogFrames: FogFrames;
  readonly viewerResolver: AuthorizedViewerResolver;
  readonly deliveryCursors: ViewerDeliveryCursors;
  readonly message: IEventMessage;
}

async function broadcastEventInMode(
  ctx: IBroadcastEventContext,
  onlyUndelivered: boolean,
): Promise<void> {
  const revealEvent = ctx.message.event as IGameEvent;
  // Resolve and validate every delayed row before the reveal frame itself can
  // advance a viewer cursor. There is no partial publication on refusal.
  const declarations = await readReadableRevealedDeclarations(
    ctx.matchId,
    ctx.store,
    ctx.session.getSession().events,
    [revealEvent],
  );
  prepareEventForSerialization(revealEvent, 'match-broadcast');
  // Only alternating movement releases a declaration at its own unit lock.
  // The lock is already committed. Check its audience at that boundary, but
  // number the move before its lock, just as reconnect reads the two rows.
  // The end of the battle likewise comes after the orders it opens.
  // Phase-wide reveals keep their existing publication order.
  const declarationsFirst =
    (revealEvent.type === GameEventType.MovementLocked ||
      revealEvent.type === GameEventType.GameEnded) &&
    declarations.length > 0;
  if (!declarationsFirst) await publishEvent(ctx, ctx.message, onlyUndelivered);
  for (const declaration of declarations) {
    await publishEvent(
      ctx,
      { ...ctx.message, event: declaration },
      true,
      revealEvent.sequence,
    );
  }
  if (declarationsFirst) await publishEvent(ctx, ctx.message, onlyUndelivered);
}

async function publishEvent(
  ctx: {
    readonly matchId: string;
    readonly store: IMatchStore;
    readonly session: InteractiveSession;
    readonly lifecycle: ServerMatchSocketLifecycle;
    readonly broadcaster: ServerMatchBroadcaster;
    readonly fogFrames: FogFrames;
    readonly viewerResolver: AuthorizedViewerResolver;
    readonly deliveryCursors: ViewerDeliveryCursors;
  },
  inputMessage: IEventMessage,
  onlyUndelivered: boolean,
  visibleThroughSequence = (inputMessage.event as IGameEvent).sequence,
): Promise<void> {
  // Resume and delayed-reveal frames can bypass a new command commit.
  const sourceEvent = prepareEventForSerialization(
    inputMessage.event as IGameEvent,
    'match-broadcast',
  );
  const message =
    sourceEvent === inputMessage.event
      ? inputMessage
      : { ...inputMessage, event: sourceEvent };
  let meta: IMatchMeta | null = null;
  try {
    meta = await ctx.store.getMatchMeta(ctx.matchId);
  } catch {
    meta = null;
  }

  const viewerCache = new Map<string, IAuthorizedViewer | null>();
  const recipients = ctx.lifecycle.attachedSockets();
  const uniquePlayerIds = Array.from(
    new Set(recipients.map((recipient) => recipient.playerId)),
  );
  await Promise.all(
    uniquePlayerIds.map((playerId) =>
      resolveViewerForBroadcast(
        ctx.viewerResolver,
        ctx.matchId,
        playerId,
        viewerCache,
      ),
    ),
  );

  const state =
    meta !== null
      ? withVisibilityAssignments(
          ctx.session.getSession().currentState,
          meta,
          ctx.session,
        )
      : null;
  const audienceContext =
    state === null
      ? undefined
      : createMatchWireSealedChoiceAudienceContext(
          ctx.session.getSession().events,
          state,
          visibleThroughSequence,
          meta?.seats ?? [],
          fullRecordConfig(meta?.config),
          (viewer) => meta !== null && leadsMatch(meta, viewer),
        );
  // One number per player per frame. Recipients are per-socket, but
  // `assign` is keyed per player: a second call for the same player
  // would append a duplicate entry and tell the extra socket N+1.
  const deliveryByPlayer = new Map<string, number>();

  for (const recipient of recipients) {
    const viewer = viewerCache.get(recipient.playerId) ?? null;
    if (viewer === null) continue;
    if (meta === null || meta.config === undefined) {
      // An unreadable config is infrastructure (1011), never permission.
      refuseFogSocket(
        recipient.socket,
        ctx.matchId,
        meta === null ? 'unavailable' : 'policy',
      );
      ctx.lifecycle.detach(recipient.socket);
      continue;
    }

    let frame: IEventMessage = message;
    const access = fogAccess(meta, viewer);
    if (access !== 'all') {
      // The frame of the reveal carries the orders it opens.
      if (visibleThroughSequence !== sourceEvent.sequence) continue;
      const event = await ctx.fogFrames.at(access, sourceEvent.sequence);
      if (!event) continue;
      frame = { ...message, event };
    }

    const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
      viewer,
      frame,
      audienceContext,
    );
    if (guarded.kind === 'failure') {
      // Skipped, the viewer would never know: no number is used up. Closed,
      // they come back and replay from the last event they have.
      closeUnprojectableSocket(
        { matchId: ctx.matchId, safeSend: ctx.broadcaster.safeSend },
        recipient.socket,
      );
      ctx.lifecycle.detach(recipient.socket);
      continue;
    }
    if (guarded.kind !== 'send') continue;
    // Numbered HERE and nowhere earlier: every frame withheld by fog or
    // omitted by the guard has already `continue`d, so it never consumes
    // one of this viewer's numbers. That is what makes their sequence
    // gapless while the authority sequence they can also see is not.
    // Additional sockets of the SAME player reuse the number already
    // assigned for this frame; they do not call `assign` again.
    let deliverySequence = deliveryByPlayer.get(recipient.playerId);
    if (deliverySequence === undefined) {
      // Skip an earlier publication, but let every socket for this player
      // share the number assigned during the current broadcast.
      if (
        // A restarted stream already holds the event behind the restart.
        (onlyUndelivered || meta.config.fogOfWar === true) &&
        ctx.deliveryCursors.deliverySequenceOf(
          recipient.playerId,
          sourceEvent.sequence,
        ) !== null
      )
        continue;
      const authority = authoritySequenceOf(sourceEvent);
      // Unacked-frame bound (E2E-14). bufferedAmount stays 0 on match
      // traffic, so it is not this bound. Asked HERE, before assign,
      // so an isolated viewer stops growing issued; they resume from
      // firstMissedAuthoritySequence after the next ack, same as a
      // reconnect. Only this viewer is refused.
      if (!ctx.deliveryCursors.admit(recipient.playerId, authority)) {
        continue;
      }
      deliverySequence = ctx.deliveryCursors.assign(
        recipient.playerId,
        authority,
      );
      deliveryByPlayer.set(recipient.playerId, deliverySequence);
    }
    // The bounded queue, applied to the fact stream. Before this, the
    // per-viewer fan-out reached `safeSend` directly - which applies no
    // cap - so `MAX_BUFFERED_BYTES` guarded only the shared broadcast
    // and a stalled viewer was handed authorized facts without limit.
    //
    // Asked HERE, after the number is assigned, and that placement is
    // the whole of the recovery. `ViewerDeliveryCursors` distinguishes a
    // frame that was never owed (withheld by fog or the guard - it
    // `continue`s above and consumes no number) from a frame that was
    // owed and lost (it consumes its number, and the resulting hole is
    // the true signal that something went missing). A backpressure
    // refusal is the second kind: the viewer was eligible and did not
    // get it. Consuming the number is what lets the rejoin resume
    // EXACTLY at the first frame it lacks - the record's entry at
    // `cursor + 1` is that frame, and the replay hands it back under the
    // number already assigned to it, so the viewer's own sequence stays
    // contiguous across the gap. Measured: move this check above
    // `assign` and the rejoin re-delivers frames the viewer already
    // applied (15 frames, 12 distinct), which the resume row catches.
    if (!ctx.broadcaster.admitForSend(recipient.socket)) continue;
    try {
      sendNumberedLiveFrame(ctx.matchId, ctx.broadcaster, recipient.socket, {
        ...guarded.value,
        deliverySequence,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'test-post-commit-send') {
        continue;
      }
      throw error;
    }
  }
}

/**
 * WHAT: fire the one-shot post-commit send fault, then send this
 * viewer's numbered live frame.
 * WHY: the fault must throw at this per-viewer send, not inside the
 * shared broadcaster, so one failed recipient cannot rewrite
 * authority or stop the remaining fan-out.
 */
function sendNumberedLiveFrame(
  matchId: string,
  broadcaster: ServerMatchBroadcaster,
  socket: IMatchSocket,
  message: IEventMessage,
): void {
  throwForPostCommitSendFault(matchId);
  broadcaster.safeSend(socket, message);
}

/**
 * Resolves one attached socket's viewer per broadcast, cached by
 * playerId so a player with two sockets is looked up once.
 * A refusal means the socket is not an admitted member: send nothing (no raw
 * fallback).
 */
async function resolveViewerForBroadcast(
  resolver: AuthorizedViewerResolver,
  matchId: string,
  playerId: string,
  cache: Map<string, IAuthorizedViewer | null>,
): Promise<IAuthorizedViewer | null> {
  const cached = cache.get(playerId);
  if (cached !== undefined) return cached;
  try {
    const viewer = await resolver.resolve(
      mintVerifiedPrincipal(playerId),
      matchId,
    );
    cache.set(playerId, viewer);
    return viewer;
  } catch (error) {
    // Nobody knows whether they are a member, so nothing is sent yet: skipped,
    // they would never learn of it. The host tries again.
    if (error instanceof MembershipSourceUnavailableError) throw error;
    cache.set(playerId, null);
    return null;
  }
}

/** Copies match side assignments, grid, and optionalRules onto engine state for fog filtering. */
export function withVisibilityAssignments(
  state: IGameState,
  meta: IMatchMeta,
  session?: Pick<InteractiveSession, 'getGrid' | 'getSession'>,
): IGameState {
  const grid =
    typeof session?.getGrid === 'function' ? session.getGrid() : undefined;
  const sessionOptionalRules =
    typeof session?.getSession === 'function'
      ? session.getSession()?.config?.optionalRules
      : undefined;
  const optionalRules = meta.config?.optionalRules ?? sessionOptionalRules;
  return buildVisibilityState(state, {
    sideAssignments: meta.sideAssignments,
    ...(grid !== undefined ? { grid } : {}),
    ...(optionalRules !== undefined ? { optionalRules } : {}),
  });
}

/**
 * The authority sequence inside an Event frame, or null when it carries
 * none. Recorded beside the delivery number so a resume can map one back
 * to the other.
 */
function authoritySequenceOf(event: unknown): number | null {
  if (typeof event !== 'object' || event === null) return null;
  const sequence = (event as { sequence?: unknown }).sequence;
  return typeof sequence === 'number' ? sequence : null;
}
