/**
 * Decisions about a player who is away in a hosted match. Whoever decides
 * (`awayDeciders`) answers with an order; once all of them have given the same
 * answer it takes effect. Answers are counted again whenever somebody who
 * decides comes or goes. Open answers and the players marked as away are kept
 * in the match's metadata and travel with every `LobbyUpdated`.
 *
 * A player whose page is connected is asked first and counts as away only when
 * they do nothing for `AWAY_QUESTION_MS`. The question lives in the match host
 * alone, so a restart drops it.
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
import {
  awayDeciders,
  missionTakeOverPlayer,
  readUnitOwners,
  standInsFor,
} from '@/lib/multiplayer/unitCommand';
import { COMPUTER_CONTROLLER } from '@/types/gameplay/GameSessionInterfaces';

import type { IServerMatchHostLobbyContext } from './ServerMatchHostLobbyIntents';

import { updateMatchSeats } from './lobby/seatUpdate';
import { lobbyUpdate } from './lobbyUpdate';

export type AwayIntent = Extract<
  IIntent['intent'],
  { readonly kind: 'TakeOver' | 'MarkSeatAi' | 'MarkAway' | 'EndAway' }
>;

const AWAY_INTENT_KINDS: readonly string[] = [
  'TakeOver',
  'MarkSeatAi',
  'MarkAway',
  'EndAway',
] satisfies readonly AwayIntent['kind'][];

export const isAwayIntent = (intent: IIntent['intent']): intent is AwayIntent =>
  AWAY_INTENT_KINDS.includes(intent.kind);

/** Nothing to say is stored as nothing, as in a match from before. */
const awayPatch = (away: IAwayState): IMatchMetaPatch => ({
  away: away.marked.length + away.votes.length > 0 ? away : undefined,
});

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
  const votes = away.votes.filter(({ slotId }) => !own.includes(slotId));
  if (!marked && votes.length === away.votes.length) return null;
  return awayPatch({
    marked: away.marked.filter((each) => each !== playerId),
    votes,
  });
}

type Vote = IAwayState['votes'][number];

/** Here: connected and not marked as away. */
export const isAtTheTable =
  (
    ctx: Pick<IServerMatchHostLobbyContext, 'isConnected'>,
    { away }: IMatchMeta,
  ) =>
  (playerId: string): boolean =>
    ctx.isConnected(playerId) && !away?.marked.includes(playerId);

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

/** Whether there is still something to decide about the seat. */
function isInQuestion(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { slotId, standIn }: Pick<Vote, 'slotId' | 'standIn'>,
): boolean {
  const held = heldWith(meta, slotId);
  if (!held) return false;
  return standIn === null
    ? isAtTheTable(ctx, meta)(held.playerId) &&
        !ctx.askedPlayers().includes(held.playerId)
    : ctx.awaitedSlots().some((each) => held.slotIds.includes(each));
}

const mayStandIn = (
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { slotId, standIn }: Pick<Vote, 'slotId' | 'standIn'>,
): boolean =>
  standIn === null ||
  standIn === COMPUTER_CONTROLLER ||
  standInsFor(meta.seats ?? [], slotId, isAtTheTable(ctx, meta)).includes(
    standIn,
  );

/** The metadata with one more answer; throws why it is refused. */
function withAnswer(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  { by, slotId: asked, standIn }: Vote,
): IMatchMetaPatch {
  const held = heldWith(meta, asked);
  if (!held) throw new LobbyStateError(`No player sits in ${asked}`);
  if (!isInQuestion(ctx, meta, { slotId: asked, standIn }))
    throw new LobbyStateError(`${asked} is not in question`);
  const deciders = awayDeciders(
    meta.seats ?? [],
    meta.hostPlayerId,
    asked,
    isAtTheTable(ctx, meta),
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
    isAtTheTable(ctx, meta),
  );
  const votes = (meta.away?.votes ?? []).filter(
    (vote) => vote.slotId === slotId && deciders.includes(vote.by),
  );
  const [first] = votes;
  return first &&
    votes.length === deciders.length &&
    votes.every(({ standIn }) => standIn === first.standIn) &&
    isInQuestion(ctx, meta, first) &&
    mayStandIn(ctx, meta, first)
    ? first
    : undefined;
}

/**
 * Carries out what everybody who decides now agrees on, and forgets answers
 * whose question is settled. An answer that could not be carried out stays,
 * and is tried again with the next count. Null when nothing changed.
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
    for (const message of handedOver)
      if (message.kind === 'Error') throw new Error(message.reason);
    messages.push(...handedOver);
  }
  const stored = await updateMatchSeats(ctx.store, ctx.matchId, (current) => {
    const away = current.away ?? NOBODY_AWAY;
    const votes = away.votes.filter((vote) => isInQuestion(ctx, current, vote));
    return votes.length === away.votes.length
      ? null
      : awayPatch({ ...away, votes });
  });
  return stored.kind === 'applied' ? { meta: stored.meta, messages } : null;
}

/** The player has let the question pass: they count as away. */
export const withSilentPlayer = (
  { away = NOBODY_AWAY, status }: IMatchMeta,
  playerId: string,
): IMatchMetaPatch | null =>
  status !== 'active' || away.marked.includes(playerId)
    ? null
    : awayPatch({ ...away, marked: [...away.marked, playerId] });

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
    ctx.isConnected,
    ctx.playerRefs,
    ctx.askedPlayers(),
    intentId,
  );
  ctx.broadcast(update);
  await ctx.refreshWait();
  return [...(counted?.messages ?? []), update];
}
