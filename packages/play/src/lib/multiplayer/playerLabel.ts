import type { IMatchSeat } from '@/types/multiplayer/Lobby';

/**
 * What to call a player on screen: the display name, else "Player". A seat
 * whose owner gave no name holds the player id as its name, which is not one.
 */
export function playerLabel(
  player:
    | { readonly playerId?: string; readonly displayName?: string }
    | null
    | undefined,
): string {
  const name = player?.displayName?.trim();
  return !name || name === player?.playerId || name.startsWith('pid_')
    ? 'Player'
    : name;
}

/**
 * What to call who sits in `seat`: with the side added when the same player
 * also sits on another, for example "Ann (Bravo)".
 */
export function seatPlayerLabel(
  seat: Pick<IMatchSeat, 'occupant' | 'side'>,
  seats: readonly Pick<IMatchSeat, 'occupant' | 'side'>[],
): string {
  const name = playerLabel(seat.occupant);
  const elsewhere = seats.some(
    ({ occupant, side }) =>
      side !== seat.side &&
      occupant !== null &&
      occupant.playerId === seat.occupant?.playerId,
  );
  return elsewhere ? `${name} (${seat.side})` : name;
}
