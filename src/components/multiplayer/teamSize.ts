import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';

/** "2 vs 2": how many seats fight on each side of the battle. */
export function teamSize(seats: readonly IMatchSeat[]): string {
  const playing = seats.filter(isPlayingSeat);
  const sides = battleSidesOfSeats(playing);
  const count = (side: 'player' | 'opponent'): number =>
    playing.filter((seat) => sides.get(seat.side) === side).length;
  return `${count('player')} vs ${count('opponent')}`;
}
