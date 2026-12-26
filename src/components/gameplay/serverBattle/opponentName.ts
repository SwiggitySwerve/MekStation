import type { IGameSession } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { lastControlChanges } from '@/lib/multiplayer/unitControlNotice';
import { GameSide } from '@/types/gameplay';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';

/**
 * The player who alone commands the side against this viewer, by the name the
 * seat list already shows them. Undefined with several players, a computer or
 * a stand-in there, in a free-for-all, for a watcher and without a name.
 */
export function soleOpponentName({
  seats,
  session,
  viewerSide,
  awayPlayerIds = [],
}: {
  readonly seats: readonly IMatchSeat[];
  readonly session: IGameSession;
  readonly viewerSide: GameSide | null;
  /** Players marked as away, whose units somebody else commands. */
  readonly awayPlayerIds?: readonly string[] | undefined;
}): string | undefined {
  if (!viewerSide) return undefined;
  const playing = seats.filter(isPlayingSeat);
  const sides = battleSidesOfSeats(playing, session.units);
  if (new Set(playing.map(({ side }) => side)).size !== 2) return undefined;
  const across = playing.filter(({ side }) => sides.get(side) !== viewerSide);
  const player = across[0]?.occupant;
  if (
    !player ||
    awayPlayerIds.includes(player.playerId) ||
    // A hidden battle names no commander on the units themselves.
    (lastControlChanges(session.events).get(player.playerId)
      ?.controllerPlayerId ?? player.playerId) !== player.playerId ||
    across.some(
      ({ kind, occupant }) =>
        kind !== 'human' || occupant?.playerId !== player.playerId,
    ) ||
    Object.values(session.currentState.units).some(
      ({ side, controllerPlayerId }) =>
        side !== viewerSide &&
        controllerPlayerId &&
        controllerPlayerId !== player.playerId,
    )
  )
    return undefined;
  const name = playerLabel(player);
  return name === playerLabel(null) ? undefined : name;
}
