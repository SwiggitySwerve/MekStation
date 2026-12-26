/** Who may speak for each side of a hosted custom objective. */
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
    hidden = false,
  }: {
    readonly seats?: readonly IMatchSeat[];
    readonly sideAssignments?: readonly ISideAssignment[];
    readonly mission?: boolean;
    readonly hidden?: boolean;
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
  const both = !mission && new Set(players.map(({ side }) => side)).size === 2;
  const speaksFor = (side: string) =>
    sides.some((held) => held === side) &&
    (sides.length === 1 ||
      !players.some(
        (other) => other.side === side && other.playerId !== playerId,
      ));
  return {
    both,
    speaksFor,
    // New hidden missions require a nondeploying host at launch. Existing
    // missions still need their host to rule against the computer.
    alone: mission || (!hidden && !both && sides.length === 1),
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
 * Number each occurrence of the same public claim, including after reload.
 * A fogged page sees every proposal, but its event ids and positions are
 * different from the server's. Never send a position in the full record.
 */
export function currentProposalNumber({
  currentState,
  events,
}: IGameSession): number {
  const claim = currentState.victoryProposal;
  return claim ? proposalCount(events, claim) : 0;
}

/** Old, unmarked draw orders may answer any earlier draw from the other side. */
export function proposalCount(
  events: IGameSession['events'],
  claim: IVictoryProposalChangedPayload,
): number {
  let number = 0;
  for (const event of events) {
    if (event.type !== GameEventType.VictoryProposalChanged) continue;
    const { by, winner } = event.payload as IVictoryProposalChangedPayload;
    if (by === claim.by && winner === claim.winner) number++;
  }
  return number;
}
