import type { IMatchSeat } from '@/types/multiplayer/Lobby';

/**
 * Battle side of every seat side named in a lobby. The first name in
 * alphabetical order plays `player`, every other name plays `opponent`.
 */
export function battleSidesOfSeats(
  seats: readonly Pick<IMatchSeat, 'side'>[],
): ReadonlyMap<string, 'player' | 'opponent'> {
  const names = Array.from(new Set(seats.map((seat) => seat.side))).sort(
    (left, right) => left.localeCompare(right),
  );
  return new Map(
    names.map((name, index) => [name, index === 0 ? 'player' : 'opponent']),
  );
}

/**
 * First assignment for one player. Shared by command admission, concessions
 * and sealed delivery; this is not a single-owner lookup for a whole side.
 * @spec openspec/specs/multiplayer-server/spec.md
 */
export function sideOfPlayer<Side extends string>(
  assignments:
    | readonly { readonly playerId: string; readonly side: Side }[]
    | null
    | undefined,
  playerId: string,
): Side | undefined {
  return assignments?.find((assignment) => assignment.playerId === playerId)
    ?.side;
}
