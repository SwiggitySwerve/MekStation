import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { ViewerDeliveryCursors } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IReconnectRequestEnvelope } from '@/lib/p2p/gameSessionEnvelope';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type {
  IMatchPaused,
  IServerMessage,
  IWentBackTo,
} from '@/types/multiplayer/Protocol';

import { rulesFingerprint } from '@/constants/appVersion';
import {
  NO_SIDE,
  openingHidesMinefields,
  playerMinefieldEvents,
} from '@/lib/battle-session/hiddenMinefields';
import { isKeptBack } from '@/lib/battle-session/sealedChoices';
import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
  mintVerifiedPrincipal,
  type IAuthorizedViewer,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { createMatchWireSealedChoiceAudienceContext } from '@/lib/multiplayer/server/projection/MatchWireSealedChoices';
import { MATCH_WIRE_PUBLICATION_BOUNDARY } from '@/lib/multiplayer/server/projection/ViewerPublicationBoundary';
import {
  streamReplay,
  type IReplayStreamFrames,
} from '@/lib/multiplayer/server/reconnection/replayStream';
import {
  answerReconnectRequest,
  type IReconnectChannel,
  type IReconnectPeerMetadata,
  type ReconnectResponseChannel,
} from '@/lib/p2p/reconnectResponse';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import {
  LEGACY_REPLAY_FIDELITY_VERSION,
  readReplayFidelityVersion,
  ReplayFidelityVersionError,
  REPLAY_FIDELITY_RELOAD_REASON,
} from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso } from '@/types/multiplayer/Protocol';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import type { IPlayerPresence } from './playerPresence';

import {
  fogAccess,
  fullRecordConfig,
  leadsMatch,
  type FogFrames,
} from './fogFrames';
import {
  hidesInformation,
  peerChannelRefusal,
  refuseFogSocket,
  FOG_REFUSAL,
  socketRefusal,
} from './fogMatchAdmission';
import { awayFor } from './givingUp';
import { inLiveOrder, recordWhenSent } from './liveOrder';
import { ownPicks, picksUnitsInLobby } from './lobby/sealedPicks';
import { lobbyUpdate } from './lobbyUpdate';

/** Reads the peers a match was logged with. */
interface IReconnectMetadataReader {
  readonly getMatchMetadata: (
    matchId: string,
  ) => Promise<IReconnectPeerMetadata | undefined>;
}

export interface IServerMatchHostReplayContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly session: InteractiveSession;
  readonly safeSend: (
    socket: IMatchSocket,
    message: IServerMessage,
    compress?: boolean,
  ) => void;
  /** Lifts a peer pause; true when it broadcast a pause transition. */
  readonly maybeResume: () => boolean;
  /** M-H3: the current pause snapshot, or null when the match runs. */
  readonly pauseSnapshot: () => IMatchPaused | null;
  readonly presence: IPlayerPresence;
  readonly playerRefs: ReadonlyMap<string, IPlayerRef>;
  readonly viewerResolver: AuthorizedViewerResolver;
  readonly deliveryCursors: ViewerDeliveryCursors;
  readonly fogFrames: FogFrames;
  /** Only on a participant's cursor resume, scoped to this specific join. */
  readonly heldAuthorities?: ReadonlySet<number>;
  /** Scoped to the authorized join. Never included in the recorded events. */
  readonly streamGeneration?: string;
  readonly replacesStream?: boolean;
  /** The last rewind of the battle, told to every viewer alike. */
  readonly wentBackTo?: IWentBackTo;
  /**
   * Last applied authority sequence on journal-backed or rewound hosts.
   * A legacy host with no rewind reads the store without a ceiling.
   */
  readonly rewindReplayCeiling: number | null;
}

/**
 * Stream missed events to one socket. When a viewer is available the
 * frames pass through the publication boundary first. Failure sends a
 * typed Error/Close and returns false so SessionJoin does not continue
 * with a raw fallback. The no-playerId path stays unguarded for the
 * historical test hook that never resolved a member.
 */
export async function sendReplay(
  ctx: IServerMatchHostReplayContext,
  socket: IMatchSocket,
  fromSeq = 0,
  playerId?: string,
  admittedViewer?: IAuthorizedViewer,
): Promise<boolean> {
  let viewer: IAuthorizedViewer | null = admittedViewer ?? null;
  if (viewer === null && playerId != null) {
    const resolution = await resolveJoinViewer(ctx, playerId);
    if (resolution.kind !== 'viewer') {
      sendJoinClose(ctx, socket, resolution);
      return false;
    }
    viewer = resolution.viewer;
  }
  // Without a member there is no stream to send, only the full record.
  const refusalOf = viewer ? socketRefusal : peerChannelRefusal;
  const refusal = await refusalOf(ctx.store, ctx.matchId);
  if (refusal) {
    refuseFogSocket(socket, ctx.matchId, refusal);
    return false;
  }
  // A declaration may predate the first lost public frame and have no
  // delivery number yet if its reveal occurred while this viewer was away.
  // Include it as a candidate. Only the publication guard can release it.
  const held = ctx.heldAuthorities;
  const earlierChoice =
    held && fromSeq > 0
      ? ctx.session
          .getSession()
          .events.find(
            (event) =>
              event.sequence < fromSeq &&
              isKeptBack(event) &&
              !held.has(event.sequence),
          )
      : undefined;
  const readFrom = earlierChoice?.sequence ?? fromSeq;
  const history =
    viewer !== null
      ? await getReplayEventsForPlayer(ctx, viewer, readFrom)
      : await getEventsFromSeq(ctx, readFrom);
  const events = held
    ? history.filter((event) => !held.has(event.sequence))
    : history;
  const frames = streamReplay(ctx.matchId, events, readFrom);
  if (viewer !== null) {
    const audienceAt = await sealedChoiceAudience(ctx);
    const audienceContext = audienceAt(Number.MAX_SAFE_INTEGER);
    const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
      viewer,
      frames,
      audienceContext,
    );
    if (guarded.kind === 'failure') {
      closeUnprojectableSocket(ctx, socket);
      return false;
    }
    const liveOrder =
      playerId != null
        ? await missedInLiveOrder(
            ctx,
            viewer,
            playerId,
            events,
            guarded.frames,
            audienceAt,
          )
        : [];
    const outbound =
      playerId != null
        ? ctx.deliveryCursors.assignTogether(() =>
            stampReplayDeliveries(
              ctx.deliveryCursors,
              playerId,
              events,
              guarded.frames,
              liveOrder,
            ),
          )
        : guarded.frames;
    const start = outbound.start;
    ctx.safeSend(
      socket,
      start.kind === 'ReplayStart'
        ? {
            ...start,
            ...(ctx.streamGeneration
              ? { streamGeneration: ctx.streamGeneration }
              : {}),
            ...(ctx.replacesStream ? { replacesStream: true as const } : {}),
            ...(ctx.wentBackTo ? { wentBackTo: ctx.wentBackTo } : {}),
          }
        : start,
    );
    const open = await openEvents(ctx, viewer, frames, audienceContext);
    for (const chunk of outbound.chunks) {
      const compress =
        chunk.kind === 'ReplayChunk' &&
        chunk.events.every((event) => open.has(JSON.stringify(event)));
      ctx.safeSend(socket, chunk, compress);
    }
    ctx.safeSend(socket, outbound.end);
    return true;
  }
  ctx.safeSend(socket, frames.start);
  for (const chunk of frames.chunks) {
    ctx.safeSend(socket, chunk);
  }
  ctx.safeSend(socket, frames.end);
  return true;
}

/**
 * The events a player who owns nothing would be sent too, word for word. Only
 * what consists of these may be compressed: the compressed length of a part
 * with an order still secret to the others can betray it. None in a match with
 * hidden information, and none for a game master, who is shown more.
 */
async function openEvents(
  ctx: IServerMatchHostReplayContext,
  viewer: IAuthorizedViewer,
  frames: IReplayStreamFrames,
  audience: ReturnType<SealedChoiceAudience>,
): Promise<ReadonlySet<string>> {
  const { config } = await ctx.store.getMatchMeta(ctx.matchId);
  if (viewer.role === 'gm' || hidesInformation(config)) return new Set();
  const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
    viewer,
    frames,
    { ...audience, isActorOwnedByViewer: () => false, mineReader: undefined },
  );
  if (guarded.kind === 'failure') return new Set();
  return new Set(
    guarded.frames.chunks.flatMap((chunk) =>
      chunk.kind === 'ReplayChunk'
        ? chunk.events.map((event) => JSON.stringify(event))
        : [],
    ),
  );
}

function authoritySequences(
  originals: readonly IGameEvent[],
): ReadonlyMap<string, number> {
  const authorityById = new Map<string, number>();
  for (const event of originals)
    if (typeof event.id === 'string')
      authorityById.set(event.id, event.sequence);
  return authorityById;
}

/**
 * The events of this replay that have no number yet, in the order in which they
 * were sent live. None if no order that was secret is among them: then that is
 * the order of the record. None either in a numbering with a mark of its own,
 * which is never taken for an earlier one.
 */
async function missedInLiveOrder(
  ctx: IServerMatchHostReplayContext,
  viewer: IAuthorizedViewer,
  playerId: string,
  originals: readonly IGameEvent[],
  frames: IReplayStreamFrames,
  audienceAt: SealedChoiceAudience,
): Promise<readonly number[]> {
  const { deliveryCursors: cursors, matchId } = ctx;
  if (cursors.numberingMark() !== undefined) return [];
  const authorityById = authoritySequences(originals);
  const owed = new Set<number>();
  for (const chunk of frames.chunks)
    if (chunk.kind === 'ReplayChunk')
      for (const event of chunk.events) {
        const authority = authoritySequenceForReplayItem(event, authorityById);
        if (
          authority !== null &&
          cursors.deliverySequenceOf(playerId, authority) === null
        )
          owed.add(authority);
      }
  const firstOrder = originals.find(
    (event) => owed.has(event.sequence) && isKeptBack(event),
  );
  if (!firstOrder) return [];
  const receipts =
    (await ctx.store.getCommandReceiptsFrom?.(matchId, firstOrder.sequence)) ??
    [];
  const history = ctx.session.getSession().events;
  return inLiveOrder(
    history,
    owed,
    (event) =>
      MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        viewer,
        { kind: 'Event', matchId, ts: nowIso(), event },
        audienceAt(event.sequence, recordWhenSent(history, event, receipts)),
      ).kind === 'send',
  );
}

/**
 * Stamp each replayed item with this viewer's deliverySequence.
 *
 * An event already in the record (matched by authority sequence)
 * reuses that index; one not yet recorded is assigned through the
 * same `ViewerDeliveryCursors.assign` live sends use, so the record
 * stays gapless. Those in `liveOrder` get theirs first. `ReplayStart.fromDeliverySequence` /
 * `ReplayEnd.toDeliverySequence` are the lowest and highest stamps in
 * this stream so the envelope span is the viewer's delivery range,
 * not iteration order (prefix events never live-sent are assigned
 * at the high end but appear first in a from-zero replay).
 */
function stampReplayDeliveries(
  cursors: ViewerDeliveryCursors,
  playerId: string,
  originals: readonly IGameEvent[],
  frames: IReplayStreamFrames,
  liveOrder: readonly number[],
): IReplayStreamFrames {
  const authorityById = authoritySequences(originals);
  for (const authority of liveOrder)
    if (cursors.deliverySequenceOf(playerId, authority) === null)
      cursors.assign(playerId, authority);
  let minDelivery: number | null = null;
  let maxDelivery: number | null = null;
  const chunks: IServerMessage[] = [];
  for (const chunk of frames.chunks) {
    if (chunk.kind !== 'ReplayChunk') {
      chunks.push(chunk);
      continue;
    }
    const deliverySequences: number[] = [];
    for (const event of chunk.events) {
      const authority = authoritySequenceForReplayItem(event, authorityById);
      const existing =
        authority !== null
          ? cursors.deliverySequenceOf(playerId, authority)
          : null;
      const deliverySequence =
        existing !== null ? existing : cursors.assign(playerId, authority);
      if (minDelivery === null || deliverySequence < minDelivery) {
        minDelivery = deliverySequence;
      }
      if (maxDelivery === null || deliverySequence > maxDelivery) {
        maxDelivery = deliverySequence;
      }
      deliverySequences.push(deliverySequence);
    }
    chunks.push({ ...chunk, deliverySequences });
  }
  const start: IServerMessage =
    minDelivery !== null && frames.start.kind === 'ReplayStart'
      ? { ...frames.start, fromDeliverySequence: minDelivery }
      : frames.start;
  if (maxDelivery === null || frames.end.kind !== 'ReplayEnd') {
    return { start, chunks, end: frames.end };
  }
  return {
    start,
    chunks,
    end: { ...frames.end, toDeliverySequence: maxDelivery },
  };
}

function authoritySequenceForReplayItem(
  event: unknown,
  authorityById: ReadonlyMap<string, number>,
): number | null {
  if (typeof event !== 'object' || event === null) return null;
  const record = event as { id?: unknown; sequence?: unknown };
  if (typeof record.id === 'string') {
    const fromOriginal = authorityById.get(record.id);
    if (typeof fromOriginal === 'number') return fromOriginal;
  }
  return typeof record.sequence === 'number' ? record.sequence : null;
}

/**
 * The single ReplayChunk gather. Activation does not delete
 * mp_match_events rows past the cut, so a raw store read would
 * resurface superseded facts. The match file can also temporarily lead
 * the applied journal. Omit either kind of unserved tail before delivery.
 */
export function getEventsFromSeq(
  ctx: Pick<
    IServerMatchHostReplayContext,
    'matchId' | 'store' | 'rewindReplayCeiling'
  >,
  seq: number,
): Promise<readonly IGameEvent[]> {
  const stored = ctx.store.getEvents(ctx.matchId, seq);
  const ceiling = ctx.rewindReplayCeiling;
  if (ceiling == null) {
    return stored;
  }
  return stored.then((events) =>
    events.filter((event) => event.sequence <= ceiling),
  );
}

export async function handleReconnectRequest(
  ctx: Pick<
    IServerMatchHostReplayContext,
    'matchId' | 'store' | 'rewindReplayCeiling'
  >,
  request: IReconnectRequestEnvelope,
  channel: ReconnectResponseChannel,
  metadataReader: IReconnectMetadataReader,
): Promise<void> {
  const metadata =
    request.matchId === ctx.matchId
      ? await metadataReader.getMatchMetadata(ctx.matchId)
      : null;

  const member =
    request.authorPeerId === metadata?.hostPeerId ||
    request.authorPeerId === metadata?.guestPeerId;
  const refusal = member
    ? await peerChannelRefusal(ctx.store, ctx.matchId)
    : false;
  if (refusal) {
    // Membership precedes the fog refusal: stale peer metadata learns nothing.
    const current =
      refusal === 'policy' &&
      (await new AuthorizedViewerResolver(
        new MatchSeatMembershipSource(ctx.store),
      )
        .resolve(mintVerifiedPrincipal(request.authorPeerId), ctx.matchId)
        .then(
          () => true,
          () => false,
        ));
    channel.broadcastReconnectReject({
      matchId: ctx.matchId,
      reason: current ? FOG_REFUSAL : 'Match in progress',
    });
    return;
  }
  await answerReconnectRequest(request, {
    matchId: ctx.matchId,
    metadata,
    channel,
    // Both peers of this channel hear every answer, so no side's finds go in it.
    getEventsFromSeq: async (seq) =>
      playerMinefieldEvents(await getEventsFromSeq(ctx, 0), NO_SIDE).filter(
        (event) => event.sequence >= seq,
      ),
  });
}

export function bindReconnectChannel(
  ctx: Pick<
    IServerMatchHostReplayContext,
    'matchId' | 'store' | 'rewindReplayCeiling'
  >,
  channel: IReconnectChannel,
  metadataReader: IReconnectMetadataReader,
): () => void {
  return channel.onReconnectRequest((request) => {
    void handleReconnectRequest(ctx, request, channel, metadataReader);
  });
}

/**
 * Whether two builds play by other rules. The host's own replays to a socket
 * that already joined name none. A client that names none does not get here
 * without an empty name (bindMultiplayerSocketConnection.ts).
 */
function buildsDiffer(theirs?: string, ours?: string): boolean {
  return theirs !== undefined && ours !== undefined && theirs !== ours;
}

/**
 * Handle a SessionJoin: resolve the joining socket's viewer first, then
 * route baseline + replay through the publication guards. Viewer
 * resolution failure sends a typed Close and no frames. Guard failure
 * sends INTERNAL_ERROR and no raw fallback.
 */
export async function handleSessionJoin(
  ctx: IServerMatchHostReplayContext,
  socket: IMatchSocket,
  playerId: string,
  /**
   * The FIRST authority sequence to send, not the last one the client
   * already holds.
   *
   * A delivery cursor already resolves to the first frame a viewer LACKS;
   * adding one to it would skip the frame a gap recovery asked for.
   */
  fromSeq?: number,
  requestedMatchId = ctx.matchId,
  replayFidelityReaderMaxVersion?: number,
  attachCompatibleSocket?: () => void,
  joiningRules?: string,
): Promise<boolean> {
  if (requestedMatchId !== ctx.matchId) {
    ctx.safeSend(socket, {
      kind: 'Error',
      matchId: ctx.matchId,
      ts: nowIso(),
      code: 'UNKNOWN_MATCH',
      reason: 'wrong-match',
    });
    return false;
  }

  const resolution = await resolveJoinViewer(ctx, playerId);
  if (resolution.kind !== 'viewer') {
    sendJoinClose(ctx, socket, resolution);
    return false;
  }
  const viewer = resolution.viewer;

  // Authorization precedes version disclosure. Check the retained seed even
  // for tail resumes, before any replay control frame or event is published.
  const created = ctx.session
    .getSession()
    .events.find((event) => event.type === GameEventType.GameCreated);
  let playsAlike = !buildsDiffer(joiningRules, rulesFingerprint());
  try {
    if (created)
      readReplayFidelityVersion(
        created.payload,
        replayFidelityReaderMaxVersion ?? LEGACY_REPLAY_FIDELITY_VERSION,
      );
  } catch (error) {
    if (
      !(error instanceof ReplayFidelityVersionError) ||
      error.code !== 'reload-required'
    )
      throw error;
    playsAlike = false;
  }
  if (!playsAlike) {
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    // Use the stored status, including lobby: never invent an active match.
    if (!sendLobbyBaseline(ctx, socket, viewer, meta)) return false;
    ctx.safeSend(socket, {
      kind: 'Error',
      matchId: ctx.matchId,
      ts: nowIso(),
      code: 'PROTOCOL_VIOLATION',
      reason: REPLAY_FIDELITY_RELOAD_REASON,
    });
    ctx.safeSend(socket, {
      kind: 'Close',
      matchId: ctx.matchId,
      ts: nowIso(),
      code: 'PROTOCOL_VIOLATION',
      reason: REPLAY_FIDELITY_RELOAD_REASON,
    });
    return false;
  }

  const requestFrom = fromSeq ?? 0;
  attachCompatibleSocket?.();
  const replayed = await sendReplay(ctx, socket, requestFrom, playerId, viewer);
  if (!replayed) return false;

  let meta: IMatchMeta;
  try {
    meta = await ctx.store.getMatchMeta(ctx.matchId);
  } catch {
    return false;
  }
  if (
    (meta.seats?.length ?? 0) > 0 &&
    !sendLobbyBaseline(ctx, socket, viewer, meta)
  )
    return false;

  // M-H3: a joiner learns a pause that is still in force. When the
  // resume above broadcast a transition, this socket already has it.
  const snapshot = ctx.maybeResume() ? null : ctx.pauseSnapshot();
  if (snapshot) {
    const guardedPause = MATCH_WIRE_PUBLICATION_BOUNDARY.guardBaseline(
      viewer,
      snapshot,
    );
    if (guardedPause.kind === 'send') ctx.safeSend(socket, guardedPause.value);
  }
  return true;
}

/** One owner for the real, viewer-authorized lobby baseline on both paths. */
function sendLobbyBaseline(
  ctx: IServerMatchHostReplayContext,
  socket: IMatchSocket,
  viewer: IAuthorizedViewer,
  meta: IMatchMeta,
): boolean {
  const session = ctx.session.getSession();
  const { away: told, ...lobby } = lobbyUpdate(
    meta,
    session,
    ctx.presence,
    ctx.playerRefs,
  );
  const away = awayFor(told, lobby.seats, session.units, viewer.principalId);
  const update = { ...lobby, ...(away && { away }) };
  const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardBaseline(viewer, update);
  if (guarded.kind === 'failure') {
    closeUnprojectableSocket(ctx, socket);
    return false;
  }
  if (guarded.kind === 'send') ctx.safeSend(socket, guarded.value);
  if (picksUnitsInLobby(meta))
    ctx.safeSend(socket, ownPicks(meta, viewer.principalId));
  return true;
}

type JoinViewerResolution =
  | { readonly kind: 'viewer'; readonly viewer: IAuthorizedViewer }
  | { readonly kind: 'refused' }
  | { readonly kind: 'unavailable' };

/**
 * Resolves the joining socket's viewer, preserving the PR 2/3
 * auth-vs-infra split: an AuthorizedViewerError (revoked or never a
 * member) is an authorization REFUSAL, while any other failure is
 * infrastructure unavailability. The two produce different typed
 * closes - revocation must never masquerade as a server fault.
 */
async function resolveJoinViewer(
  ctx: IServerMatchHostReplayContext,
  playerId: string,
): Promise<JoinViewerResolution> {
  try {
    const viewer = await ctx.viewerResolver.resolve(
      mintVerifiedPrincipal(playerId),
      ctx.matchId,
    );
    return { kind: 'viewer', viewer };
  } catch (error) {
    if (error instanceof AuthorizedViewerError) return { kind: 'refused' };
    return { kind: 'unavailable' };
  }
}

/**
 * Typed Close for join viewer-resolution failure. No baseline or replay
 * frames are sent on this path (fail closed).
 */
export function sendJoinClose(
  ctx: IServerMatchHostReplayContext,
  socket: IMatchSocket,
  resolution: JoinViewerResolution,
): void {
  const refused = resolution.kind === 'refused';
  ctx.safeSend(socket, {
    kind: 'Close',
    matchId: ctx.matchId,
    ts: nowIso(),
    code: refused ? 'AUTH_REJECTED' : 'INTERNAL_ERROR',
    reason: refused
      ? 'not an active member of this match'
      : 'membership verification unavailable',
  });
  socket.close(
    refused ? 1008 : 1011,
    refused
      ? 'not an active member of this match'
      : 'membership verification unavailable',
  );
}

/**
 * Close a viewer whose copy of an event cannot be made. Reason is the constant
 * projection message so a payload fragment cannot ride out.
 */
export function closeUnprojectableSocket(
  ctx: Pick<IServerMatchHostReplayContext, 'matchId' | 'safeSend'>,
  socket: IMatchSocket,
): void {
  ctx.safeSend(socket, {
    kind: 'Close',
    matchId: ctx.matchId,
    ts: nowIso(),
    code: 'INTERNAL_ERROR',
    reason: 'viewer projection unavailable',
  });
  socket.close(1011, 'viewer projection unavailable');
}

/** A member of a match with hidden information is replayed their stream. */
async function getReplayEventsForPlayer(
  ctx: IServerMatchHostReplayContext,
  viewer: IAuthorizedViewer,
  fromSeq: number,
): Promise<readonly IGameEvent[]> {
  const access = fogAccess(await ctx.store.getMatchMeta(ctx.matchId), viewer);
  return access === 'all'
    ? getEventsFromSeq(ctx, fromSeq)
    : ctx.fogFrames.since(access, fromSeq);
}

type SealedChoiceAudience = Awaited<ReturnType<typeof sealedChoiceAudience>>;

/**
 * Who may read a sealed order once the record is out up to a sequence. Give
 * `events` for the record as it was at an earlier time.
 */
async function sealedChoiceAudience(ctx: IServerMatchHostReplayContext) {
  const { events: history, currentState } = ctx.session.getSession();
  try {
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    const state = withVisibilityAssignments(currentState, meta, ctx.session);
    return (visibleThroughSequence: number, events = history) =>
      createMatchWireSealedChoiceAudienceContext(
        events,
        state,
        visibleThroughSequence,
        meta.seats ?? [],
        fullRecordConfig(meta.config),
        (viewer) => leadsMatch(meta, viewer),
      );
  } catch {
    // Without seats nothing sealed is shown, and no dice of a mined battle.
    const hidesMinefields = openingHidesMinefields(history);
    return () => ({ hidesMinefields });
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
