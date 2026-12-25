import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';

/** "2 vs 2" or "1 vs 1 vs 1": how many seats fight on each side. */
export function teamSize(seats: readonly IMatchSeat[]): string {
  const playing = seats.filter(isPlayingSeat);
  const count = (name: string): number =>
    playing.filter((seat) => seat.side === name).length;
  return Array.from(battleSidesOfSeats(playing).keys(), count).join(' vs ');
}
