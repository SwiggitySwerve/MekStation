/** Who may speak for each side of a hosted custom objective. */
import type { IDeclareResultPayload } from '@/lib/multiplayer/gameIntentMap';
import type {
  IMatchConfig,
  ISideAssignment,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameSession,
  IVictoryProposalChangedPayload,
} from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  sideAssignmentsOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';

/**
 * Count people, never computer seats or watchers. Old records without seats
 * still name the players by side. A stand-in does not replace the voter.
 * A shared device speaks for both sides only where the side has no second
 * player of its own. Otherwise that player must make or answer its claims.
 */
export function hostedResultOptions(
  playerId: string,
  {
    seats,
    sideAssignments = [],
    mission = false,
  }: {
    readonly seats?: readonly IMatchSeat[];
    readonly sideAssignments?: readonly ISideAssignment[];
    readonly mission?: boolean;
  },
): {
  readonly both: boolean;
  readonly speaksFor: (side: string) => boolean;
  readonly alone: boolean;
} {
  const players = seats?.length
    ? sideAssignmentsOfSeats(seats.filter(isPlayingSeat))
    : sideAssignments;
  const sides = sidesOfPlayer(players, playerId);
  const humanSides = new Set(players.map(({ side }) => side)).size;
  const speaksFor = (side: string) =>
    sides.some((held) => held === side) &&
    (sides.length === 1 ||
      !players.some(
        (other) => other.side === side && other.playerId !== playerId,
      ));
  return {
    both: !mission && humanSides === 2,
    speaksFor,
    // needsGameMaster guards new launches. In a running battle against the
    // computer, even a hidden save from before that guard needs a ruling.
    alone: mission || (humanSides === 1 && sides.length === 1),
  };
}

/** Only a neutral host can decide a hidden objective without an opponent. */
export function needsGameMaster(
  config: Pick<IMatchConfig, 'customObjective' | 'fogOfWar'>,
  hostPlays: boolean,
  bothSidesHavePlayers: boolean,
): boolean {
  return (
    config.customObjective !== undefined &&
    config.fogOfWar === true &&
    hostPlays &&
    !bothSidesHavePlayers
  );
}

/**
 * A fogged page sees every proposal, but its event ids and positions are
 * different from the server's. Never send a position in the full record.
 * Agree names a result. Decline and Withdraw name none, so even a different
 * result or a change of proposer must advance their number.
 */
export function currentProposalNumber(
  { currentState, events }: IGameSession,
  winner: IDeclareResultPayload['winner'],
): number {
  const claim = currentState.victoryProposal;
  if (!claim) return 0;
  return proposalCount(events, winner === null ? undefined : claim);
}

/** Count public offers, excluding withdrawals and refusals. */
export function proposalCount(
  events: IGameSession['events'],
  claim?: IVictoryProposalChangedPayload,
): number {
  let number = 0;
  for (const event of events) {
    if (event.type !== GameEventType.VictoryProposalChanged) continue;
    const { by, winner } = event.payload as IVictoryProposalChangedPayload;
    if (
      winner !== null &&
      (!claim || (by === claim.by && winner === claim.winner))
    )
      number++;
  }
  return number;
}
