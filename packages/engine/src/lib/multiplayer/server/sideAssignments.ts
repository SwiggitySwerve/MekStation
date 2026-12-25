import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { ALL_GAME_SIDES, isFreeForAll } from '@/utils/gameplay/battleSides';
import { itemAt } from '@/utils/indexed';

/**
 * Battle side of every seat side named in a lobby, in alphabetical order:
 * Alpha is the first side of the battle, Bravo the second, and so on. Give
 * the `units` of a stored match: a free-for-all from before battles had more
 * than two sides has only two in its units, and there every name after the
 * first plays `opponent`.
 */
export function battleSidesOfSeats(
  seats: readonly Pick<IMatchSeat, 'side'>[],
  units?: readonly { readonly side: string }[],
): ReadonlyMap<string, GameSide> {
  const names = Array.from(new Set(seats.map((seat) => seat.side))).sort(
    (left, right) => left.localeCompare(right),
  );
  const twoSided =
    units && !isFreeForAll(units.map(({ side }) => side as GameSide));
  return new Map(
    names.flatMap((name, index) => {
      const side = ALL_GAME_SIDES[twoSided ? Math.min(index, 1) : index];
      return side ? [[name, side] as const] : [];
    }),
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
  const battleSides = battleSidesOfSeats(playing, units);
  const owned = new Map(playing.map((seat) => [seat.slotId, [] as Unit[]]));
  for (const side of new Set(battleSides.values())) {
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

/** Every player with every battle side they sit on, each pair once. */
export function sideAssignmentsOfSeats(
  seats: readonly IMatchSeat[],
  units?: readonly { readonly side: string }[],
): { readonly playerId: string; readonly side: GameSide }[] {
  const battleSides = battleSidesOfSeats(seats, units);
  const pairs = new Map<string, { playerId: string; side: GameSide }>();
  for (const { kind, occupant, side: name } of seats) {
    const side = battleSides.get(name);
    if (kind !== 'human' || !occupant || !side) continue;
    const { playerId } = occupant;
    pairs.set(JSON.stringify([playerId, side]), { playerId, side });
  }
  return Array.from(pairs.values());
}

/**
 * The sides one player holds: none for someone who only watches, several for
 * a host whose friends play at the same computer. Shared by command
 * admission, concessions and what is sent to whom; others may hold the same
 * side.
 */
export function sidesOfPlayer<Side extends string>(
  assignments:
    | readonly { readonly playerId: string; readonly side: Side }[]
    | null
    | undefined,
  playerId: string,
): readonly Side[] {
  return Array.from(
    new Set(
      (assignments ?? []).flatMap((each) =>
        each.playerId === playerId ? [each.side] : [],
      ),
    ),
  );
}
