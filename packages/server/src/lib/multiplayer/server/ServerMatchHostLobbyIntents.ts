import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { PendingPeerTracker } from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import type { IServerMatchHostCaptureContext } from '@/lib/multiplayer/server/ServerMatchHostCaptureContext';
import type { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { intentRefusalMessage } from '@/lib/multiplayer/server/intentRefusal';
import {
  canLaunch,
  leaveSeat,
  LobbyStateError,
  occupySeat,
  reassignSeat,
  setAiSlot,
  setHumanSlot,
  setReady,
} from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import {
  isLobbyIntentKind,
  lobbyIntentAllowedInStatus,
  MATCH_INTENT_KINDS,
  type LobbyIntentKind,
} from '@/lib/multiplayer/server/matchIntentKinds';
import {
  sideAssignmentsOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
import { InvalidMatchStatusTransitionError } from '@/types/multiplayer/MatchStatus';
import { nowIso } from '@/types/multiplayer/Protocol';
import { oneSideEachRefusal } from '@/utils/gameplay/hiddenInformation';
import { logger } from '@/utils/logger';

import type { IPlayerPresence } from './playerPresence';

import { recordIsClosed } from './fogMatchAdmission';
import {
  disconnectedSlots,
  LAUNCH_WAITS_FOR_DISCONNECTED,
  SEAT_PLAYER_IS_BACK,
} from './lobby/lobbyPresence';
import { LobbyRefusal } from './lobby/lobbyRefusal';
import {
  lobbyPlayer,
  resultLaunchRefusal,
  seatsAtLaunch,
} from './lobby/matchRoles';
import {
  assertPickAdmitted,
  assertUnitPicked,
  picksUnitsInLobby,
  settledPicks,
  withPick,
} from './lobby/sealedPicks';
import { updateMatchSeats, type SeatUpdateResult } from './lobby/seatUpdate';
import { lobbyUpdate } from './lobbyUpdate';
import { markMatchCompleted } from './matchCompletion';
import { metaRevision } from './matchRoomCodes';
import {
  handleAwayIntent,
  isAwayIntent,
  type AwayIntent,
} from './ServerMatchHostAway';

export interface IServerMatchHostLobbyContext extends IServerMatchHostCaptureContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly session: InteractiveSession;
  readonly playerRefs: ReadonlyMap<string, IPlayerRef>;
  readonly pendingPeers: PendingPeerTracker;
  readonly broadcast: (message: IServerMessage) => void;
  readonly sendRefusal: (message: IServerMessage) => void;
  readonly broadcastEvent: (
    message: IServerMessage & { kind: 'Event' },
  ) => Promise<void>;
  readonly maybeResume: () => void;
  /** Hand the units of a player a co-op mission awaits to its host now. */
  readonly takeOverMissionUnits: (
    playerId: string,
  ) => Promise<readonly IServerMessage[]>;
  /** Give the units of an awaited seat to a teammate or the computer. */
  readonly handOver: (
    slotId: string,
    standIn: string,
  ) => Promise<readonly IServerMessage[]>;
  /** Pause or resume after a change of who is away, and tell everybody. */
  readonly refreshWait: () => Promise<void>;
  /** Every seat whose player the battle waits for. */
  readonly awaitedSlots: () => readonly string[];
  /** Builds the battle from the sealed choices; throws what the host reads. */
  readonly prepareBattle: (meta: IMatchMeta) => Promise<IPreparedBattle>;
  readonly presence: IPlayerPresence;
  /** Tells the players of one side, and nobody else, how the lobby is now. */
  readonly tellSide: (meta: IMatchMeta, side: string) => void;
  /** Asks a connected player; without an answer in time they are away. */
  readonly askWhetherHere: (playerId: string) => void;
  /**
   * Take `sides` out through the journal; none aborts the game. Resolves to
   * null when this match does not use the journal.
   */
  readonly commitConcession: (
    envelope: Pick<IIntent, 'playerId' | 'intentId'>,
    sides: readonly GameSide[],
  ) => Promise<readonly IServerMessage[] | null>;
}

/** The battle of a lobby whose players chose their own units, built and not yet open. */
export interface IPreparedBattle {
  readonly units: NonNullable<IMatchMeta['unitBootstrap']>;
  /** The lobby it was built from; a later change makes it void. */
  readonly revision: number;
  /** Serves the battle in place of the lobby. Rejects when it is not stored. */
  readonly open: () => Promise<void>;
}

interface ILobbyIntentMutation {
  readonly seats: IMatchSeat[];
  readonly status?: IMatchMeta['status'];
  readonly sealedPicks?: IMatchMeta['sealedPicks'];
  readonly clearRoomCode?: boolean;
}

type LobbyIntent = Extract<
  IIntent['intent'],
  {
    readonly kind: Exclude<
      LobbyIntentKind,
      'ForfeitMatch' | AwayIntent['kind']
    >;
  }
>;

type LobbyIntentHandler<K extends LobbyIntent['kind']> = (
  ctx: IServerMatchHostLobbyContext,
  seats: readonly IMatchSeat[],
  envelope: IIntent,
  intent: Extract<LobbyIntent, { readonly kind: K }>,
  meta: IMatchMeta,
) => ILobbyIntentMutation;

type LobbyIntentHandlers = {
  readonly [K in LobbyIntent['kind']]: LobbyIntentHandler<K>;
};

const LOBBY_INTENT_HANDLERS: LobbyIntentHandlers = {
  OccupySeat: (ctx, seats, envelope, intent, meta) => ({
    seats: occupySeat(
      seats,
      intent.slotId,
      lobbyPlayer(meta, ctx.playerRefs, envelope.playerId),
      meta.config.unitsPerPlayer,
    ),
  }),
  LeaveSeat: (_ctx, seats, envelope, intent) => ({
    seats: leaveSeat(seats, intent.slotId, envelope.playerId),
  }),
  ReassignSeat: (_ctx, seats, _envelope, intent, { config }) => ({
    seats: reassignSeat(
      seats,
      intent.slotId,
      intent.toSide,
      intent.toSeat,
      config.unitsPerPlayer,
    ),
  }),
  SetAiSlot: (_ctx, seats, _envelope, intent) => ({
    seats: setAiSlot(seats, intent.slotId, intent.aiProfile),
  }),
  SetHumanSlot: (ctx, seats, _envelope, { slotId }) => {
    const player = seats.find((seat) => seat.slotId === slotId)?.occupant;
    // The host's page may not know yet that they are back.
    if (player && ctx.presence.isConnected(player.playerId))
      throw new LobbyRefusal(SEAT_PLAYER_IS_BACK);
    return { seats: setHumanSlot(seats, slotId) };
  },
  SetReady: (_ctx, seats, envelope, intent, meta) => {
    const next = handleSetReady(
      seats,
      intent.slotId,
      envelope.playerId,
      intent.ready,
    );
    if (intent.ready) assertUnitPicked(meta, intent.slotId);
    return { seats: next };
  },
  PickUnit: (_ctx, seats, envelope, intent, meta) => ({
    seats: seats.slice(),
    sealedPicks: withPick(meta, envelope.playerId, intent),
  }),
  LaunchMatch: (ctx, seats, envelope, _intent, meta) => {
    const nextSeats = seats.slice();
    if (!canLaunch(nextSeats)) {
      throw new LobbyStateError(
        'Cannot launch: every seat must be filled and ready, with at least one player',
      );
    }
    const refusal = resultLaunchRefusal(meta);
    if (refusal) throw new LobbyRefusal(refusal);
    return {
      seats: seatsAtLaunch(
        nextSeats,
        lobbyPlayer(meta, ctx.playerRefs, envelope.playerId),
      ),
      status: 'active',
      clearRoomCode: true,
    };
  },
};

/** Status gate plus handler against the metadata it is handed; may throw. */
function deriveLobbyMutation(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  envelope: IIntent,
): ILobbyIntentMutation {
  const intent = envelope.intent;
  if (
    !isLobbyIntentKind(intent.kind) ||
    !lobbyIntentAllowedInStatus(intent.kind, meta.status)
  ) {
    throw new LobbyStateError(
      `Intent ${intent.kind} is not allowed in match status ${meta.status}`,
    );
  }
  const handler = LOBBY_INTENT_HANDLERS[intent.kind as LobbyIntent['kind']];
  const mutation = handler(
    ctx,
    meta.seats ?? [],
    envelope,
    intent as never,
    meta,
  );
  const refusal = oneSideEachRefusal(mutation.seats, meta.config);
  if (refusal) throw new LobbyRefusal(refusal);
  // A battle that starts without a player would only wait for them. Whoever
  // sent this order is here.
  const isHere = (playerId: string) =>
    playerId === envelope.playerId || ctx.presence.isConnected(playerId);
  if (
    intent.kind === 'LaunchMatch' &&
    disconnectedSlots(meta, isHere).length > 0
  )
    throw new LobbyRefusal(LAUNCH_WAITS_FOR_DISCONNECTED);
  return mutation;
}

export async function handleLobbyIntent(
  ctx: IServerMatchHostLobbyContext,
  envelope: IIntent,
): Promise<readonly IServerMessage[]> {
  const out: IServerMessage[] = [];
  const meta = await ctx.store.getMatchMeta(ctx.matchId);
  const intent = envelope.intent;
  const closed = recordIsClosed(meta);

  const reject = (
    code: 'AUTH_REJECTED' | 'INVALID_INTENT' | 'STORE_FAILURE',
    reason: string,
    /** Words the sender may read in place of the general ones. */
    shown?: string,
  ): readonly IServerMessage[] => {
    const err = {
      ...intentRefusalMessage(
        ctx.matchId,
        code,
        closed || isAwayIntent(intent) ? undefined : reason,
        envelope,
      ),
      ...(shown === undefined ? {} : { reason: shown }),
    };
    ctx.sendRefusal(err);
    return [err];
  };
  const refuse = (e: unknown): readonly IServerMessage[] =>
    reject(
      'INVALID_INTENT',
      e instanceof Error ? e.message : 'Lobby state machine rejected',
      e instanceof LobbyRefusal ? e.message : undefined,
    );

  if (
    isLobbyIntentKind(intent.kind) &&
    MATCH_INTENT_KINDS[intent.kind].hostOnly &&
    envelope.playerId !== meta.hostPlayerId
  ) {
    return reject(
      'AUTH_REJECTED',
      `Intent ${intent.kind} requires host privileges`,
    );
  }

  // Forfeit ends the game through the engine rather than writing seats, so
  // only it decides from this first read.
  if (intent.kind === 'ForfeitMatch') {
    if (!lobbyIntentAllowedInStatus(intent.kind, meta.status)) {
      return refuse(
        new LobbyStateError(
          `Intent ${intent.kind} is not allowed in match status ${meta.status}`,
        ),
      );
    }
    return handleMissionForfeit(ctx, meta, envelope);
  }

  if (isAwayIntent(intent)) {
    try {
      const messages = await handleAwayIntent(ctx, meta, envelope, intent);
      // A change of command names no order, so the sender gets a receipt.
      if (envelope.intentId !== undefined)
        ctx.sendRefusal({
          kind: 'IntentAck',
          matchId: ctx.matchId,
          ts: nowIso(),
          intentId: envelope.intentId,
        });
      return messages;
    } catch (e) {
      return e instanceof LobbyStateError
        ? refuse(e)
        : reject(
            'STORE_FAILURE',
            e instanceof Error ? e.message : 'The decision was not stored',
          );
    }
  }

  // Whether a unit can fight, and the battle itself, take longer to work out
  // than a guarded write may last, so both come before it.
  let battle: IPreparedBattle | undefined;
  if (picksUnitsInLobby(meta)) {
    try {
      if (intent.kind === 'PickUnit') {
        deriveLobbyMutation(ctx, meta, envelope);
        await assertPickAdmitted(meta, intent.unit);
      }
      if (intent.kind === 'LaunchMatch') {
        deriveLobbyMutation(ctx, meta, envelope);
        battle = await ctx.prepareBattle(meta);
      }
    } catch (e) {
      if (!closed && !(e instanceof LobbyStateError))
        logger.error(
          `[ServerMatchHost ${ctx.matchId}] ${intent.kind} failed`,
          e,
        );
      return refuse(e);
    }
  }

  // Every other lobby intent is derived from the metadata at write time and
  // stored with the revision it was derived from, so a concurrent seat write
  // (REST spectate, detach, another intent) is merged, never overwritten.
  const attempt: {
    mutation: ILobbyIntentMutation | null;
    refusal: unknown;
    derivations: number;
  } = { mutation: null, refusal: null, derivations: 0 };
  let result: SeatUpdateResult;
  try {
    result = await updateMatchSeats(ctx.store, ctx.matchId, (current) => {
      attempt.derivations += 1;
      attempt.mutation = null;
      attempt.refusal = null;
      let mutation: ILobbyIntentMutation;
      try {
        mutation = deriveLobbyMutation(ctx, current, envelope);
        if (battle && battle.revision !== metaRevision(current))
          throw new LobbyRefusal('The lobby just changed. Launch it again.');
      } catch (e) {
        attempt.refusal = e;
        return null;
      }
      attempt.mutation = mutation;
      const sealedPicks = settledPicks({
        ...current,
        seats: mutation.seats,
        sealedPicks: mutation.sealedPicks ?? current.sealedPicks,
      });
      // Save the name with the same guarded write that releases the last
      // host seat. On taking a seat or launching, the seat holds it again.
      const holdsHost = (seat: IMatchSeat) =>
        seat.occupant?.playerId === current.hostPlayerId;
      const priorHost = current.seats?.find(holdsHost)?.occupant;
      const seated = mutation.seats.some(holdsHost);
      return {
        seats: mutation.seats,
        ...(!seated && priorHost && { lobbyHost: priorHost }),
        ...(seated && current.lobbyHost && { lobbyHost: undefined }),
        playerIds: lobbyPlayerIds(mutation.seats),
        sideAssignments: sideAssignmentsOfSeats(
          mutation.seats,
          battle?.units ?? meta.unitBootstrap,
        ),
        status: mutation.status ?? current.status,
        ...(sealedPicks && { sealedPicks }),
        ...(battle && { unitBootstrap: battle.units, sealedPicks: undefined }),
        ...(mutation.clearRoomCode ? { roomCode: null } : {}),
      };
    });
  } catch (e) {
    // The match moved on between the read and this write (for example it
    // completed under a LaunchMatch). That is a refused intent, not a store
    // fault, so it carries the intent code and is logged, never swallowed.
    if (e instanceof InvalidMatchStatusTransitionError) {
      if (!closed)
        logger.warn(
          `[ServerMatchHost ${ctx.matchId}] lobby intent ${intent.kind} refused: match status changed concurrently`,
          { from: e.from, to: e.to },
        );
      return refuse(e);
    }
    return reject(
      'STORE_FAILURE',
      e instanceof Error ? e.message : 'Lobby persist failed',
    );
  }

  if (attempt.refusal !== null) {
    if (!closed && attempt.derivations > 1) {
      // Only a concurrent change can make the second look differ from the
      // first, so a refusal here is a lost race worth a trace.
      logger.warn(
        `[ServerMatchHost ${ctx.matchId}] lobby intent ${intent.kind} refused after a concurrent metadata change`,
        { reason: String(attempt.refusal) },
      );
    }
    return refuse(attempt.refusal);
  }
  if (result.kind === 'busy') {
    return reject(
      'STORE_FAILURE',
      'Lobby update conflicted with concurrent changes; retry',
    );
  }
  try {
    await battle?.open();
  } catch (e) {
    return reject(
      'STORE_FAILURE',
      e instanceof Error ? e.message : 'The battle could not be stored',
    );
  }
  if (intent.kind === 'PickUnit') {
    // Everybody else would learn when a unit is chosen, and so how many are.
    const { intentId } = envelope;
    if (intentId === undefined) return [];
    const taken: IServerMessage = {
      kind: 'IntentAck',
      matchId: ctx.matchId,
      ts: nowIso(),
      intentId,
    };
    ctx.sendRefusal(taken);
    return [taken];
  }
  const update = lobbyUpdate(
    result.meta,
    ctx.session.getSession(),
    ctx.presence,
    ctx.playerRefs,
    envelope.intentId,
  );
  ctx.broadcast(update);
  out.push(update);
  ctx.maybeResume();
  return out;
}

/**
 * The host of a mission gives up for everyone, which ends the game. Between
 * players nobody can make another side lose, so there it is refused. A refusal
 * leaves the reconnect times and the session as they are.
 */
async function handleMissionForfeit(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  envelope: Pick<IIntent, 'playerId' | 'intentId'>,
): Promise<readonly IServerMessage[]> {
  const { intentId } = envelope;
  const out: IServerMessage[] = [];
  const sides = meta.coopMission
    ? (sidesOfPlayer(
        meta.sideAssignments,
        meta.hostPlayerId,
      ) as readonly GameSide[])
    : [];
  if (sides.length === 0) {
    const err = intentRefusalMessage(
      ctx,
      'INVALID_INTENT',
      meta.coopMission ? 'side-not-played' : 'only-a-mission-is-forfeited',
      intentId,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  const committed = await ctx.commitConcession(envelope, sides);
  if (committed !== null) {
    if (!committed.some((message) => message.kind === 'Error'))
      ctx.pendingPeers.clearAll();
    return committed;
  }

  ctx.installFreshCapture();
  try {
    concedeSides(ctx.session, sides);
  } catch (e) {
    const err = intentRefusalMessage(
      ctx,
      'INVALID_INTENT',
      e instanceof Error ? e.message : 'Forfeit rejected by engine',
      intentId,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  const newEvents = ctx.stampRollsOnNewEvents(ctx.drainNewEvents());
  for (const event of newEvents) {
    try {
      await ctx.store.appendEvent(ctx.matchId, event);
    } catch (e) {
      const err = intentRefusalMessage(
        ctx,
        'STORE_FAILURE',
        e instanceof Error ? e.message : 'Store append failed',
        intentId,
      );
      ctx.sendRefusal(err);
      return [err];
    }
    const envelopeOut: IServerMessage = {
      kind: 'Event',
      matchId: ctx.matchId,
      ts: nowIso(),
      event,
    };
    await ctx.broadcastEvent(envelopeOut);
    out.push(envelopeOut);
  }
  await markMatchCompleted(ctx.store, ctx.matchId, newEvents);
  ctx.pendingPeers.clearAll();
  return out;
}

/** Make each side lose. */
export function concedeSides(
  session: Pick<InteractiveSession, 'concede' | 'isGameOver'>,
  sides: readonly GameSide[],
): void {
  // The first concession can end the battle for the others.
  sides.forEach((side, index) => {
    if (index === 0 || !session.isGameOver()) session.concede(side);
  });
}

function handleSetReady(
  seats: readonly IMatchSeat[],
  slotId: string,
  playerId: string,
  ready: boolean,
): IMatchSeat[] {
  const seat = seats.find((s) => s.slotId === slotId);
  if (!seat) {
    throw new LobbyStateError(`Unknown slotId: ${slotId}`);
  }
  if (!seat.occupant || seat.occupant.playerId !== playerId) {
    throw new LobbyStateError(
      `Player ${playerId} cannot toggle ready on slot ${slotId} they don't occupy`,
    );
  }
  return setReady(seats, slotId, ready);
}

function lobbyPlayerIds(seats: readonly IMatchSeat[]): string[] {
  return Array.from(
    new Set(
      seats
        .filter((seat) => seat.kind === 'human')
        .map((seat) => seat.occupant?.playerId)
        .filter((playerId): playerId is string => Boolean(playerId)),
    ),
  );
}
