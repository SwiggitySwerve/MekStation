/**
 * Decisions about a player who is away in a hosted match. Whoever decides
 * (`awayDeciders`) answers with an order; once all of them have given the same
 * answer it takes effect. Answers are counted again whenever somebody who
 * decides comes or goes. Open answers and the players marked as away are kept
 * in the match's metadata and travel with every `LobbyUpdated`.
 *
 * A player whose page is connected is asked first and counts as away only when
 * they do nothing for `AWAY_QUESTION_MS`. That takes a battle that waits for
 * them (`waitsForPlayer`), and nobody asks again for `AWAY_ANSWERED_MS` after
 * an answer. A player whose connection was just lost still counts as here
 * (`countsAsHere`). These times live in the match host alone.
 *
 * A co-op mission has its own rule: its host takes over at once, and nobody
 * else decides.
 */
import type {
  IMatchMeta,
  IMatchMetaPatch,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IAwayState,
  IIntent,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { LobbyStateError } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { awaitedCommanders } from '@/lib/multiplayer/turnOwnership';
import {
  awayDeciders,
  matchUnitOwners,
  missionTakeOverPlayer,
  playersGivingUp,
  playersWhoFight,
  readUnitOwners,
  standInsFor,
  waitsForPlayer,
} from '@/lib/multiplayer/unitCommand';
import { COMPUTER_CONTROLLER } from '@/types/gameplay/GameSessionInterfaces';
import { GIVES_UP } from '@/types/multiplayer/Protocol';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';

import type { IServerMatchHostLobbyContext } from './ServerMatchHostLobbyIntents';

import { awayPatch, declineGivingUp, priorVote, voteReceipt } from './givingUp';
import { updateMatchSeats } from './lobby/seatUpdate';
import { lobbyUpdate } from './lobbyUpdate';
import { countsAsHere, isAtTheTable } from './playerPresence';

const AWAY_INTENT_KINDS = [
  'TakeOver',
  'MarkSeatAi',
  'MarkAway',
  'EndAway',
  'DeclineConcede',
] as const satisfies readonly IIntent['intent']['kind'][];

export type AwayIntent = Extract<
  IIntent['intent'],
  { readonly kind: (typeof AWAY_INTENT_KINDS)[number] }
>;

export const isAwayIntent = (intent: IIntent['intent']): intent is AwayIntent =>
  (AWAY_INTENT_KINDS as readonly string[]).includes(intent.kind);

const NOBODY_AWAY: IAwayState = { marked: [], votes: [] };

/**
 * The player is here: what was asked about them is void. Only an order of
 * theirs (`acted`) ends being marked as away; a page connects by itself. Null
 * when there is nothing to change.
 */
export function withoutAbsence(
  { away, seats }: IMatchMeta,
  playerId: string,
  acted: boolean,
): IMatchMetaPatch | null {
  if (!away) return null;
  const marked = away.marked.includes(playerId);
  if (marked && !acted) return null;
  const own = (seats ?? []).flatMap(({ occupant, slotId }) =>
    occupant?.playerId === playerId ? [slotId] : [],
  );
  const votes = away.votes.filter(
    ({ slotId, standIn }) => standIn === GIVES_UP || !own.includes(slotId),
  );
  if (!marked && votes.length === away.votes.length) return null;
  return awayPatch({
    marked: away.marked.filter((each) => each !== playerId),
    votes,
  });
}

type Vote = IAwayState['votes'][number];

/** The player of the seat, and every seat they hold on that side. */
function heldWith({ seats = [] }: IMatchMeta, slotId: string) {
  const seat = seats.find((each) => each.slotId === slotId);
  const playerId = seat?.kind === 'human' ? seat.occupant?.playerId : undefined;
  if (!seat || playerId === undefined) return undefined;
  const slotIds = seats.flatMap((each) =>
    each.occupant?.playerId === playerId && each.side === seat.side
      ? [each.slotId]
      : [],
  );
  return { playerId, slotIds };
}

/** The players any one of whom can give the next order. */
const awaitedPlayers = (
  { session, awaitedSlots }: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
): readonly string[] => {
  // During a pause only another player's outstanding vote can hold up play.
  if (awaitedSlots().length > 0) return [];
  const battle = session.getSession();
  return awaitedCommanders(
    matchUnitOwners(meta, battle.units),
    battle,
    meta.seats ?? [],
  );
};

/** What `waitsForPlayer` looks at. */
const waitIn = (ctx: IServerMatchHostLobbyContext, meta: IMatchMeta) => ({
  votes: meta.away?.votes ?? [],
  seats: meta.seats ?? [],
  hostPlayerId: meta.hostPlayerId,
  isHere: countsAsHere(ctx.presence, meta),
});

/** Whether there is still something to decide about the seat. */
function isInQuestion(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { by, slotId, standIn }: Vote,
): boolean {
  // A proposal to give up is nothing about somebody away: see `givingUp`.
  if (standIn === GIVES_UP) return true;
  const held = heldWith(meta, slotId);
  if (!held) return false;
  const { playerId, slotIds } = held;
  if (standIn !== null)
    return (
      !countsAsHere(ctx.presence, meta)(playerId) &&
      ctx.awaitedSlots().some((each) => slotIds.includes(each))
    );
  return (
    isAtTheTable(ctx.presence, meta)(playerId) &&
    !ctx.presence.asked.has(playerId) &&
    !ctx.presence.answered.has(playerId) &&
    waitsForPlayer(playerId, by, {
      ...waitIn(ctx, meta),
      awaited: awaitedPlayers(ctx, meta),
    })
  );
}

const mayStandIn = (
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { slotId, standIn }: Pick<Vote, 'slotId' | 'standIn'>,
): boolean =>
  standIn === null ||
  standIn === COMPUTER_CONTROLLER ||
  standInsFor(
    meta.seats ?? [],
    slotId,
    isAtTheTable(ctx.presence, meta),
  ).includes(standIn);

/** The metadata with one more answer; throws why it is refused. */
function withAnswer(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { by, slotId: asked, standIn }: Vote,
): IMatchMetaPatch {
  const held = heldWith(meta, asked);
  if (!held) throw new LobbyStateError(`No player sits in ${asked}`);
  if (!isInQuestion(ctx, meta, { slotId: asked, by, standIn }))
    throw new LobbyStateError(`${asked} is not in question`);
  const deciders = awayDeciders(
    meta.seats ?? [],
    meta.hostPlayerId,
    asked,
    countsAsHere(ctx.presence, meta),
  );
  if (!deciders.includes(by))
    throw new LobbyStateError(`${by} does not decide about ${asked}`);
  if (!mayStandIn(ctx, meta, { slotId: asked, standIn }))
    throw new LobbyStateError(`${standIn} cannot stand in for ${asked}`);
  // However many seats the player holds there, the first stands for all.
  const [slotId = asked] = held.slotIds;
  const away = meta.away ?? NOBODY_AWAY;
  const others = away.votes.filter(
    (vote) => vote.slotId !== slotId || vote.by !== by,
  );
  return awayPatch({ ...away, votes: [...others, { slotId, by, standIn }] });
}

/** What everybody who decides now has answered alike, if they have. */
function agreedVote(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  slotId: string,
): Vote | undefined {
  const deciders = awayDeciders(
    meta.seats ?? [],
    meta.hostPlayerId,
    slotId,
    countsAsHere(ctx.presence, meta),
  );
  const votes = (meta.away?.votes ?? []).filter(
    (vote) => vote.slotId === slotId && deciders.includes(vote.by),
  );
  const [first] = votes;
  return first &&
    votes.length === deciders.length &&
    votes.every(
      (vote) => vote.standIn === first.standIn && isInQuestion(ctx, meta, vote),
    ) &&
    mayStandIn(ctx, meta, first)
    ? first
    : undefined;
}

/**
 * Carries out what everybody who decides now agrees on, and forgets answers
 * whose question is settled. An answer that could not be carried out stays,
 * and is tried again with the next count. Null when nothing changed, also while
 * a saved order is held: the answers are then counted once it is out.
 */
export async function countVotes(ctx: IServerMatchHostLobbyContext): Promise<{
  readonly meta: IMatchMeta;
  readonly messages: readonly IServerMessage[];
} | null> {
  const meta = await ctx.store.getMatchMeta(ctx.matchId);
  const open = meta.status === 'active' ? (meta.away?.votes ?? []) : [];
  if (open.length === 0) return null;
  const messages: IServerMessage[] = [];
  for (const slotId of new Set(open.map((vote) => vote.slotId))) {
    const vote = agreedVote(ctx, meta, slotId);
    if (!vote) continue;
    if (vote.standIn === null) {
      ctx.askWhetherHere(heldWith(meta, slotId)!.playerId);
      continue;
    }
    const handedOver = await ctx.handOver(slotId, vote.standIn);
    if (!handedOver) return null;
    for (const message of handedOver)
      if (message.kind === 'Error') throw new Error(message.reason);
    messages.push(...handedOver);
  }
  const stored = await updateMatchSeats(ctx.store, ctx.matchId, (current) => {
    const away = current.away ?? NOBODY_AWAY;
    const votes = away.votes.filter((vote) => {
      // Restart grace delays a handover. Only an actual return cancels it.
      if (vote.standIn !== null && vote.standIn !== GIVES_UP) {
        const held = heldWith(current, vote.slotId);
        if (held && ctx.presence.isReconnecting(held.playerId)) return true;
      }
      return isInQuestion(ctx, current, vote);
    });
    return votes.length === away.votes.length
      ? null
      : awayPatch({ ...away, votes });
  });
  return stored.kind === 'applied' ? { meta: stored.meta, messages } : null;
}

/**
 * The player has let the question pass: they count as away, unless nothing
 * waits for them any more.
 */
export function withSilentPlayer(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  playerId: string,
): IMatchMetaPatch | null {
  const { away = NOBODY_AWAY, status } = meta;
  if (status !== 'active' || away.marked.includes(playerId)) return null;
  const awaited = awaitedPlayers(ctx, meta);
  const wait = { ...waitIn(ctx, meta), awaited };
  return awaited.includes(playerId) ||
    away.votes.some(({ by }) => waitsForPlayer(playerId, by, wait))
    ? awayPatch({ ...away, marked: [...away.marked, playerId] })
    : null;
}

/** Whether the player may answer a proposal to give up for the side. */
function hasSayIn(
  { session }: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  playerId: string,
  side: string,
): boolean {
  const { currentState, units } = session.getSession();
  return (
    playersWhoFight(
      matchUnitOwners(meta, units),
      battleUnits(currentState),
      side,
      (each) => each === playerId,
    ).length > 0 ||
    playersGivingUp(
      meta.away?.votes ?? [],
      meta.seats ?? [],
      side,
      units,
    ).includes(playerId)
  );
}

/** Carries out one of the orders above; throws why it is refused. */
export async function handleAwayIntent(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { playerId: by, intentId }: IIntent,
  intent: AwayIntent,
): Promise<readonly IServerMessage[]> {
  if (meta.status !== 'active')
    throw new LobbyStateError(`${intent.kind} needs a running battle`);
  // Whoever gives an order is back; the match host has noted it by now.
  if (intent.kind === 'EndAway') return [];
  if (intent.kind === 'DeclineConcede') {
    if (meta.coopMission || !hasSayIn(ctx, meta, by, intent.side))
      throw new LobbyStateError(`${by} has no say for ${intent.side}`);
    const receipt = voteReceipt(by, intentId, intent);
    const prior = priorVote(meta, receipt);
    if (prior === 'same') return [];
    if (prior === 'conflict') throw new LobbyStateError('Vote id already used');
    const { units } = ctx.session.getSession();
    ctx.tellSide(
      await declineGivingUp(
        ctx.store,
        ctx.matchId,
        units,
        intent.side,
        receipt,
        intent.proposalNumber,
      ),
      intent.side,
    );
    return [];
  }

  if (meta.coopMission) {
    // A mission has no seats: its launch recorded who owns which unit.
    const missing =
      intent.kind === 'TakeOver' && by === meta.hostPlayerId
        ? missionTakeOverPlayer(
            readUnitOwners(meta.unitBootstrap),
            ctx.awaitedSlots(),
            intent.slotId,
            by,
          )
        : undefined;
    if (missing === undefined)
      throw new LobbyStateError(
        'TakeOver requires an awaited player on the host side',
      );
    return ctx.takeOverMissionUnits(missing);
  }
  // Its units are pooled: nobody there takes over from anybody.
  if (meta.coopCampaign && intent.kind !== 'MarkSeatAi')
    throw new LobbyStateError(`${intent.kind} needs units with an owner`);

  const standIn =
    intent.kind === 'MarkAway'
      ? null
      : intent.kind === 'MarkSeatAi'
        ? COMPUTER_CONTROLLER
        : (intent.playerId ?? by);
  const vote = { by, slotId: intent.slotId, standIn };
  const stored = await updateMatchSeats(ctx.store, ctx.matchId, (current) =>
    withAnswer(ctx, current, vote),
  );
  if (stored.kind === 'busy')
    throw new Error('The answer conflicted with other changes; give it again');
  const counted = await countVotes(ctx);
  const update = lobbyUpdate(
    counted?.meta ?? stored.meta,
    ctx.session.getSession(),
    ctx.presence,
    ctx.playerRefs,
    intentId,
  );
  ctx.broadcast(update);
  await ctx.refreshWait();
  return [...(counted?.messages ?? []), update];
}
