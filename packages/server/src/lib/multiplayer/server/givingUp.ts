/**
 * Teammates who are here give up only together. The first `Concede` of a side
 * proposes it, the last one ends the battle for the side, and a
 * `DeclineConcede` of any of them takes the proposal back. Other orders leave
 * it open. It is one more vote in `IAwayState`, with the seat of the voter.
 *
 * Nobody but the players of that side may read that there is a proposal, so
 * everything that carries votes goes through `awayFor`. An agreement is never
 * completed by a teammate who leaves: it takes one more order.
 */
import type {
  IMatchMeta,
  IMatchMetaPatch,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IAwayState, IIntent } from '@/types/multiplayer/Protocol';

import { LobbyStateError } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import {
  sideAssignmentsOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
import { playersGivingUp } from '@/lib/multiplayer/unitCommand';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { GIVES_UP } from '@/types/multiplayer/Protocol';

import { updateMatchSeats } from './lobby/seatUpdate';

type SidedUnits = readonly { readonly side: string }[];

/** Nothing to say is stored and sent as nothing, as in a match from before. */
export const awayPatch = (away: IAwayState): IMatchMetaPatch => ({
  away: away.marked.length + away.votes.length > 0 ? away : undefined,
});

/** Whether the vote gives up for the side. */
const isFor = (
  vote: IAwayState['votes'][number],
  seats: readonly IMatchSeat[],
  side: string,
  units: SidedUnits | undefined,
): boolean => playersGivingUp([vote], seats, side, units).length > 0;

/** What the player may read of the votes: a proposal only of their own side. */
export function awayFor(
  away: IAwayState | undefined,
  seats: readonly IMatchSeat[],
  units: SidedUnits | undefined,
  playerId: string,
): IAwayState | undefined {
  if (!away?.votes.some(({ standIn }) => standIn === GIVES_UP)) return away;
  const held = sidesOfPlayer(
    sideAssignmentsOfSeats(seats.filter(isPlayingSeat), units),
    playerId,
  );
  const votes = away.votes.filter(
    (vote) =>
      vote.standIn !== GIVES_UP ||
      held.some((side) => isFor(vote, seats, side, units)),
  );
  const { marked, votes: _votes, ...running } = away;
  return marked.length + votes.length + Object.keys(running).length > 0
    ? { ...away, votes }
    : undefined;
}

type VoteReceipt = NonNullable<IMatchMeta['voteReceipts']>[number];

export function voteReceipt(
  playerId: string,
  intentId: string | undefined,
  intent: Extract<IIntent['intent'], { kind: 'Concede' | 'DeclineConcede' }>,
): VoteReceipt | undefined {
  return intentId === undefined
    ? undefined
    : {
        playerId,
        intentId,
        kind: intent.kind,
        side: intent.side,
        proposalOnly: intent.kind === 'Concede' && !!intent.proposalOnly,
        ...(intent.proposalNumber !== undefined && {
          proposalNumber: intent.proposalNumber,
        }),
      };
}

/** Check before counting teammates. An earlier agreement may now end the game. */
export function priorVote(meta: IMatchMeta, receipt: VoteReceipt | undefined) {
  if (!receipt) return 'new';
  const prior = meta.voteReceipts?.find(
    ({ playerId, intentId }) =>
      playerId === receipt.playerId && intentId === receipt.intentId,
  );
  if (!prior) return 'new';
  return prior.kind === receipt.kind &&
    prior.side === receipt.side &&
    prior.proposalOnly === receipt.proposalOnly &&
    prior.proposalNumber === receipt.proposalNumber
    ? 'same'
    : 'conflict';
}

// Keep the acknowledgement and vote in a single guarded metadata write.
// Even an accepted no-op must not affect a later proposal.
function recordVote(
  meta: IMatchMeta,
  receipt: VoteReceipt | undefined,
  patch: IMatchMetaPatch | null,
): IMatchMetaPatch | null {
  if (!receipt) return patch;
  if (priorVote(meta, receipt) !== 'new') return null;
  return { ...patch, voteReceipts: [...(meta.voteReceipts ?? []), receipt] };
}

// An older client has no number. Its answer is unambiguous only for the
// first proposal. A numbered answer can never start a vote or concede alone
// after a withdrawal, even if no replacement has been proposed yet.
export function matchesConcession(
  meta: IMatchMeta,
  side: string,
  open: boolean,
  proposalNumber: number | undefined,
): boolean {
  return open
    ? (proposalNumber ?? 1) === (meta.concessionNumbers?.[side] ?? 1)
    : proposalNumber === undefined;
}

/** Records that the player gives up for the side, once. */
export async function proposeGivingUp(
  store: IMatchStore,
  matchId: string,
  units: SidedUnits,
  playerId: string,
  side: string,
  receipt: VoteReceipt | undefined,
  proposalNumber: number | undefined,
): Promise<IMatchMeta> {
  const stored = await updateMatchSeats(store, matchId, (meta) => {
    const { away = { marked: [], votes: [] }, seats = [] } = meta;
    const agreed = playersGivingUp(away.votes, seats, side, units);
    if (!matchesConcession(meta, side, agreed.length > 0, proposalNumber))
      throw new LobbyStateError('The proposal changed.');
    if (agreed.includes(playerId)) return recordVote(meta, receipt, null);
    const vote = seats
      .filter(({ occupant }) => occupant?.playerId === playerId)
      .map(({ slotId }) => ({
        slotId,
        by: playerId,
        standIn: GIVES_UP,
        ...(meta.concessionNumbers?.[side] && {
          proposalNumber: meta.concessionNumbers[side],
        }),
      }))
      .find((each) => isFor(each, seats, side, units));
    return recordVote(
      meta,
      receipt,
      vote ? awayPatch({ ...away, votes: [...away.votes, vote] }) : null,
    );
  });
  if (stored.kind === 'busy')
    throw new Error('The proposal conflicted with other changes; try again');
  return stored.meta;
}

/** Takes the proposal of the side back; the metadata as it is then. */
export async function declineGivingUp(
  store: IMatchStore,
  matchId: string,
  units: SidedUnits,
  side: string,
  receipt: VoteReceipt | undefined,
  proposalNumber: number | undefined,
): Promise<IMatchMeta> {
  const stored = await updateMatchSeats(store, matchId, (meta) => {
    const { away, seats = [] } = meta;
    const votes = (away?.votes ?? []).filter(
      (vote) => !isFor(vote, seats, side, units),
    );
    const open = away && votes.length !== away.votes.length;
    if (!matchesConcession(meta, side, !!open, proposalNumber))
      throw new LobbyStateError('The proposal changed.');
    return recordVote(
      meta,
      receipt,
      open
        ? {
            ...awayPatch({ ...away, votes }),
            concessionNumbers: {
              ...meta.concessionNumbers,
              [side]: (meta.concessionNumbers?.[side] ?? 1) + 1,
            },
          }
        : null,
    );
  });
  if (stored.kind === 'busy')
    throw new Error('The answer conflicted with other changes; give it again');
  return stored.meta;
}
