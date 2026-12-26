/** Who may speak for each side of a hosted custom objective. */
import type { ISideAssignment } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  sideAssignmentsOfSeats,
  sidesOfPlayer,
} from '@/lib/multiplayer/server/sideAssignments';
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
    // Only the host may use this exception, in open play against the computer.
    alone: !hidden && !both && (mission || sides.length === 1),
  };
}
