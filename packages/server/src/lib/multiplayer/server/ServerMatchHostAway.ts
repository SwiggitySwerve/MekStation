/**
 * Decisions about a player who is away in a hosted match. Whoever decides
 * (`awayDeciders`) answers with an order; once all of them have given the same
 * answer it takes effect. Open answers and the players marked as away are kept
 * in the match's metadata and travel with every `LobbyUpdated`.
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

interface IAnswer {
  /** The seat that stands for all of the player's on its side. */
  readonly slotId: string;
  readonly agreed: boolean;
  readonly patch: IMatchMetaPatch | null;
}

/** Counts one answer about a seat; throws why it is refused. */
function countAnswer(
  ctx: IServerMatchHostLobbyContext,
  meta: IMatchMeta,
  by: string,
  asked: string,
  standIn: string | null,
): IAnswer {
  const seats = meta.seats ?? [];
  const away = meta.away ?? NOBODY_AWAY;
  const isHere = (playerId: string) =>
    ctx.isConnected(playerId) && !away.marked.includes(playerId);
  const seat = seats.find(({ slotId }) => slotId === asked);
  const absent = seat?.kind === 'human' ? seat.occupant?.playerId : undefined;
  if (!seat || absent === undefined)
    throw new LobbyStateError(`No player sits in ${asked}`);
  const held = seats.flatMap(({ occupant, side, slotId }) =>
    occupant?.playerId === absent && side === seat.side ? [slotId] : [],
  );
  const awaited = ctx.awaitedSlots().some((slotId) => held.includes(slotId));
  if (standIn === null ? !isHere(absent) : !awaited)
    throw new LobbyStateError(`${asked} is not in question`);
  const deciders = awayDeciders(seats, meta.hostPlayerId, asked, isHere);
  if (!deciders.includes(by))
    throw new LobbyStateError(`${by} does not decide about ${asked}`);
  if (
    standIn !== null &&
    standIn !== COMPUTER_CONTROLLER &&
    !standInsFor(seats, asked, isHere).includes(standIn)
  )
    throw new LobbyStateError(`${standIn} cannot stand in for ${asked}`);

  const [slotId = asked] = held;
  const others = away.votes.filter(
    (vote) => vote.slotId !== slotId || vote.by !== by,
  );
  const votes = [...others, { slotId, by, standIn }];
  const agreed = deciders.every((decider) =>
    votes.some(
      (vote) =>
        vote.slotId === slotId &&
        vote.by === decider &&
        vote.standIn === standIn,
    ),
  );
  if (!agreed) return { slotId, agreed, patch: awayPatch({ ...away, votes }) };
  const open = away.votes.filter((vote) => vote.slotId !== slotId);
  const unchanged = standIn !== null && open.length === away.votes.length;
  return {
    slotId,
    agreed,
    patch: unchanged
      ? null
      : awayPatch({
          marked: standIn === null ? [...away.marked, absent] : away.marked,
          votes: open,
        }),
  };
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
  let answer: IAnswer | undefined;
  const stored = await updateMatchSeats(ctx.store, ctx.matchId, (current) => {
    answer = countAnswer(ctx, current, by, intent.slotId, standIn);
    return answer.patch;
  });
  if (stored.kind === 'busy' || !answer)
    throw new Error('The answer conflicted with other changes; give it again');
  const handedOver =
    answer.agreed && standIn !== null
      ? await ctx.handOver(answer.slotId, standIn)
      : [];
  const messages = [...handedOver];
  if (stored.kind === 'applied' || handedOver.length === 0) {
    const update = lobbyUpdate(
      stored.meta,
      ctx.session.getSession(),
      ctx.isConnected,
      intentId,
    );
    ctx.broadcast(update);
    messages.push(update);
  }
  await ctx.refreshWait();
  return messages;
}
