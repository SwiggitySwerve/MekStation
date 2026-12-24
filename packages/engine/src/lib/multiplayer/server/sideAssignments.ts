import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { itemAt } from '@/utils/indexed';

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
 * The units of every playing seat, by slot id: a side's units belong to its
 * seats in seat order, repeating when there are more units than seats.
 */
export function unitsOfSeats<Unit extends { readonly side: string }>(
  seats: readonly IMatchSeat[],
  units: readonly Unit[],
): ReadonlyMap<string, readonly Unit[]> {
  const playing = seats.filter(isPlayingSeat);
  const battleSides = battleSidesOfSeats(playing);
  const owned = new Map(playing.map((seat) => [seat.slotId, [] as Unit[]]));
  for (const side of ['player', 'opponent']) {
    const sideSeats = playing.filter(
      (seat) => battleSides.get(seat.side) === side,
    );
    if (sideSeats.length === 0) continue;
    units
      .filter((unit) => unit.side === side)
      .forEach((unit, index) =>
        owned
          .get(itemAt(sideSeats, index % sideSeats.length).slotId)
          ?.push(unit),
      );
  }
  return owned;
}

/**
 * First assignment for one player. Shared by command admission, concessions
 * and sealed delivery; this is not a single-owner lookup for a whole side.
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
