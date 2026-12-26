import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { PendingPeerTracker } from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import type { IServerMatchHostCaptureContext } from '@/lib/multiplayer/server/ServerMatchHostCaptureContext';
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
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  isLobbyIntentKind,
  lobbyIntentAllowedInStatus,
  MATCH_INTENT_KINDS,
  type LobbyIntentKind,
} from '@/lib/multiplayer/server/matchIntentKinds';
import {
  battleSidesOfSeats,
  sideAssignmentsOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
import {
  mayTakeOverSeat,
  missionTakeOverPlayer,
  readUnitOwners,
} from '@/lib/multiplayer/unitCommand';
import {
  GameEventType,
  type GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { InvalidMatchStatusTransitionError } from '@/types/multiplayer/MatchStatus';
import { nowIso } from '@/types/multiplayer/Protocol';
import { oneSideEachRefusal } from '@/utils/gameplay/hiddenInformation';
import { logger } from '@/utils/logger';

import {
  disconnectedSlots,
  LAUNCH_WAITS_FOR_DISCONNECTED,
} from './lobby/lobbyPresence';
import { LobbyRefusal } from './lobby/lobbyRefusal';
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
  /** Hand the units of an awaited player to the host now. */
  readonly takeOverSeat: (
    playerId: string,
  ) => Promise<readonly IServerMessage[]>;
  /**
   * The computer has the player's seat; units they stood in for do not. What
   * is returned writes it into the battle, once everyone knows the new seats.
   */
  readonly noteSeatReplaced: (playerId: string) => Promise<() => Promise<void>>;
  /** Seats past their reconnect time with nobody to stand in yet. */
  readonly unattendedSlots: readonly string[];
  /** Builds the battle from the sealed choices; throws what the host reads. */
  readonly prepareBattle: (meta: IMatchMeta) => Promise<IPreparedBattle>;
  /** Whether the player has an open connection to this match. */
  readonly isConnected: (playerId: string) => boolean;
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
  /**
   * Pending-peer entry to drop once the seat write is applied. The handler
   * can run again after a conflict, so it must not touch host state itself.
   */
  readonly clearPendingFor?: string;
}

type LobbyIntent = Extract<
  IIntent['intent'],
  {
    readonly kind: Exclude<LobbyIntentKind, 'ForfeitMatch' | 'TakeOver'>;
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

/** Every seat whose player the battle waits for. */
function awaitedSlots(ctx: IServerMatchHostLobbyContext): readonly string[] {
  return [
    ...ctx.pendingPeers.getAllPending().flatMap((entry) => entry.slotIds),
    ...ctx.unattendedSlots,
  ];
}

const LOBBY_INTENT_HANDLERS: LobbyIntentHandlers = {
  OccupySeat: (ctx, seats, envelope, intent, { config }) => ({
    seats: occupySeat(
      seats,
      intent.slotId,
      senderRef(ctx.playerRefs, envelope),
      config.unitsPerPlayer,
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
  SetHumanSlot: (_ctx, seats, _envelope, intent) => ({
    seats: setHumanSlot(seats, intent.slotId),
  }),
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
  LaunchMatch: (ctx, seats, envelope) => {
    const nextSeats = seats.slice();
    if (!canLaunch(nextSeats)) {
      throw new LobbyStateError(
        'Cannot launch: every seat must be filled and ready, with at least one player',
      );
    }
    // A host who took no side runs the battle: the seat keeps them a member.
    const leads = !nextSeats.some(
      ({ occupant }) => occupant?.playerId === envelope.playerId,
    );
    return {
      seats: leads
        ? addSpectatorSeat(nextSeats, senderRef(ctx.playerRefs, envelope))
        : nextSeats,
      status: 'active',
      clearRoomCode: true,
    };
  },
  MarkSeatAi: (ctx, seats, _envelope, intent) => {
    const target = seats.find((s) => s.slotId === intent.slotId);
    if (!target) {
      throw new LobbyStateError(`Unknown slotId: ${intent.slotId}`);
    }
    const droppedPlayerId = target.occupant?.playerId ?? null;
    const awaited = awaitedSlots(ctx);
    if (
      target.kind !== 'human' ||
      droppedPlayerId === null ||
      !awaited.includes(target.slotId)
    ) {
      throw new LobbyStateError(
        'MarkSeatAi requires a pending occupied human seat',
      );
    }
    // Whoever holds several seats is replaced in all that are waited for. A
    // seat for which a teammate stands in stays theirs.
    return {
      seats: seats
        .filter(
          ({ occupant, slotId }) =>
            occupant?.playerId === droppedPlayerId && awaited.includes(slotId),
        )
        .reduce(
          (next, { slotId }) => setAiSlot(next, slotId, intent.aiProfile),
          seats.slice(),
        ),
      clearPendingFor: droppedPlayerId,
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
    playerId === envelope.playerId || ctx.isConnected(playerId);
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

  const reject = (
    code: 'AUTH_REJECTED' | 'INVALID_INTENT' | 'STORE_FAILURE',
    reason: string,
    /** Words the sender may read in place of the general ones. */
    shown?: string,
  ): readonly IServerMessage[] => {
    const err = {
      ...intentRefusalMessage(ctx.matchId, code, reason, envelope.intentId),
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
    return handleMissingSideForfeit(ctx, meta, envelope);
  }

  // A take-over changes who commands a unit, never who sits in the seat, so
  // the player who returns finds their seat and gets the unit back.
  if (intent.kind === 'TakeOver') {
    const seats = meta.seats ?? [];
    const awaited = awaitedSlots(ctx);
    // A mission has no seats: its launch recorded who owns which unit.
    const playerId = meta.coopMission
      ? missionTakeOverPlayer(
          readUnitOwners(meta.unitBootstrap),
          awaited,
          intent.slotId,
          envelope.playerId,
        )
      : mayTakeOverSeat(seats, awaited, intent.slotId, envelope.playerId)
        ? seats.find((seat) => seat.slotId === intent.slotId)?.occupant
            ?.playerId
        : undefined;
    if (
      playerId === undefined ||
      // Its units are pooled: nobody there takes over from anybody.
      meta.coopCampaign !== undefined ||
      !lobbyIntentAllowedInStatus(intent.kind, meta.status)
    )
      return refuse(
        new LobbyStateError(
          'TakeOver requires an awaited player on the host side',
        ),
      );
    return ctx.takeOverSeat(playerId);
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
      if (!(e instanceof LobbyStateError))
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
      return {
        seats: mutation.seats,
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
    if (attempt.derivations > 1) {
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
  const replaced = attempt.mutation?.clearPendingFor;
  let recordReplaced: (() => Promise<void>) | undefined;
  if (replaced !== undefined) {
    ctx.pendingPeers.clearPending(replaced);
    recordReplaced = await ctx.noteSeatReplaced(replaced);
  }

  const update = lobbyUpdate(
    result.meta,
    ctx.session.getSession(),
    ctx.isConnected,
    envelope.intentId,
  );
  ctx.broadcast(update);
  out.push(update);
  await recordReplaced?.();
  ctx.maybeResume();
  return out;
}

type ForfeitMeta = Pick<
  IMatchMeta,
  'hostPlayerId' | 'sideAssignments' | 'coopMission' | 'seats' | 'unitBootstrap'
>;

/**
 * The sides that lose by `ForfeitMatch`, or why the order is refused.
 *
 * Between players it is every side facing the host that is missing: it has
 * a human seat and the battle waits for every one of them. A rival who is
 * there never loses for an absent teammate, as when a reconnect time runs out
 * and a teammate takes over instead.
 *
 * In a mission the other side is the server, so it is the host's own side.
 */
function losingSides(
  ctx: IServerMatchHostLobbyContext,
  meta: ForfeitMeta,
):
  | { readonly sides: readonly GameSide[] }
  | {
      readonly refusal:
        | 'side-not-played'
        | 'forfeit-needs-the-rival-side-missing';
    } {
  const hostSides = sidesOfPlayer(
    meta.sideAssignments,
    meta.hostPlayerId,
  ) as readonly GameSide[];
  if (meta.coopMission) {
    if (hostSides.length === 0) return { refusal: 'side-not-played' };
    return { sides: hostSides };
  }
  const awaited = awaitedSlots(ctx);
  const present = new Set(hostSides);
  const missing = new Set<GameSide>();
  const seats = meta.seats ?? [];
  const battleSides = battleSidesOfSeats(seats, meta.unitBootstrap);
  for (const { kind, occupant, slotId, side: name } of seats) {
    if (kind !== 'human' || occupant === null) continue;
    const held = sidesOfPlayer(meta.sideAssignments, occupant.playerId);
    // Of several sides, a seat speaks only for its own.
    const own = held.length > 1 ? battleSides.get(name) : held[0];
    if (own)
      (awaited.includes(slotId) ? missing : present).add(own as GameSide);
  }
  const sides = Array.from(missing).filter((side) => !present.has(side));
  return sides.length > 0
    ? { sides }
    : { refusal: 'forfeit-needs-the-rival-side-missing' };
}

/**
 * Make the missing sides lose, which ends the game unless others fight on
 * (see `losingSides`). A refusal leaves the reconnect times and the session
 * as they are.
 */
async function handleMissingSideForfeit(
  ctx: IServerMatchHostLobbyContext,
  meta: ForfeitMeta,
  envelope: Pick<IIntent, 'playerId' | 'intentId'>,
): Promise<readonly IServerMessage[]> {
  const { intentId } = envelope;
  const out: IServerMessage[] = [];
  const forfeit = losingSides(ctx, meta);
  if ('refusal' in forfeit) {
    const err = intentRefusalMessage(
      ctx.matchId,
      'INVALID_INTENT',
      forfeit.refusal,
      intentId,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  const committed = await ctx.commitConcession(envelope, forfeit.sides);
  if (committed !== null) {
    if (!committed.some((message) => message.kind === 'Error'))
      settleForfeit(
        ctx,
        meta,
        forfeit.sides,
        committed.some(
          (message) =>
            message.kind === 'Event' &&
            (message.event as IGameEvent).type === GameEventType.GameEnded,
        ),
      );
    return committed;
  }

  ctx.installFreshCapture();
  try {
    concedeSides(ctx.session, forfeit.sides);
  } catch (e) {
    const err = intentRefusalMessage(
      ctx.matchId,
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
        ctx.matchId,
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
  settleForfeit(
    ctx,
    meta,
    forfeit.sides,
    await markMatchCompleted(ctx.store, ctx.matchId, newEvents),
  );
  return out;
}

/** Make each side lose, or abort the game when none is named. */
export function concedeSides(
  session: Pick<InteractiveSession, 'abortMatch' | 'concede' | 'isGameOver'>,
  sides: readonly GameSide[],
): void {
  if (sides.length === 0) session.abortMatch();
  // The first concession can end the battle for the others.
  sides.forEach((side, index) => {
    if (index === 0 || !session.isGameOver()) session.concede(side);
  });
}

/** Stop waiting for whom the forfeit took out. */
function settleForfeit(
  ctx: IServerMatchHostLobbyContext,
  meta: ForfeitMeta,
  sides: readonly GameSide[],
  ended: boolean,
): void {
  if (ended) return ctx.pendingPeers.clearAll();
  for (const { playerId, side } of meta.sideAssignments)
    if (sides.includes(side as GameSide))
      ctx.pendingPeers.clearPending(playerId);
  ctx.maybeResume();
}

function senderRef(
  playerRefs: ReadonlyMap<string, IPlayerRef>,
  { playerId }: IIntent,
): IPlayerRef {
  return playerRefs.get(playerId) ?? { playerId, displayName: playerId };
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
