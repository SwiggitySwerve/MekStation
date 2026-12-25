/**
 * Units aboard another. The state holds them apart from `units`, so nothing on
 * the board can see, count, stack with or shoot them. What happens to one (a
 * new turn, a cargo hit, a change of command) goes through the same reducers
 * as for a unit on the board.
 */
import type {
  IGameState,
  IPassenger,
  IUnitGameState,
} from '@/types/gameplay/GameSessionStateTypes';
import type {
  IUnitBoardedPayload,
  IUnitGotOffPayload,
} from '@/types/gameplay/GameSessionStatusEvents';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

import { MovementType } from '@/types/gameplay/HexGridInterfaces';

import { getUnitOperability } from '../unitOperability';

type Aboard = Pick<IGameState, 'passengers'>;

/** The units aboard `carrierId`, in the order they boarded. */
export const passengersOf = (
  { passengers }: Aboard,
  carrierId: string,
): readonly IPassenger[] =>
  Object.values(passengers ?? {}).filter(
    (passenger) => passenger.carrierId === carrierId,
  );

/**
 * The units that are here: on the board, or aboard one that is, whose hex they
 * share. For what counts a side's units; not for what happens on the board.
 */
export function unitsPresent({
  units,
  passengers,
}: Pick<IGameState, 'units' | 'passengers'>): IGameState['units'] {
  if (!passengers) return units;
  const present = { ...units };
  for (const [id, { carrierId, unit }] of Object.entries(passengers)) {
    const { position } = units[carrierId] ?? unit;
    present[id] = { ...unit, position };
  }
  return present;
}

/** Names who rides in `carrierId`, as far as `roster` may tell them. */
export function passengerStatusLines(
  state: Aboard,
  carrierId: string,
  roster: readonly { readonly id: string; readonly name: string }[],
): readonly string[] {
  const names = passengersOf(state, carrierId).flatMap(
    ({ unit }) => roster.find(({ id }) => id === unit.id)?.name ?? [],
  );
  return names.length > 0 ? [`Carrying ${names.join(', ')}`] : [];
}

/** The units, each carrier with the number it now has aboard. */
function withCounts(
  units: IGameState['units'],
  passengers: Readonly<Record<string, IPassenger>>,
): IGameState['units'] {
  const next = { ...units };
  for (const unit of Object.values(units)) {
    if (!unit.troopRooms) continue;
    const count = passengersOf({ passengers }, unit.id).length;
    if (count === (unit.passengersAboard ?? 0)) continue;
    const { passengersAboard: _former, ...empty } = unit;
    next[unit.id] = count > 0 ? { ...empty, passengersAboard: count } : empty;
  }
  return next;
}

/** The state with these passengers, and without the field when none is left. */
export function withPassengers<T extends Pick<IGameState, 'units'> & Aboard>(
  { passengers: _former, ...state }: T,
  passengers: Readonly<Record<string, IPassenger>>,
): Omit<T, 'passengers'> & Aboard {
  const next = { ...state, units: withCounts(state.units, passengers) };
  return Object.keys(passengers).length > 0 ? { ...next, passengers } : next;
}

/** Moves the units that the opening put inside another in there. */
export function seatPassengers<T extends Pick<IGameState, 'units'>>(
  roster: readonly Pick<IGameUnit, 'id' | 'aboard'>[],
  state: T,
): T & Aboard {
  const units = { ...state.units };
  const passengers: Record<string, IPassenger> = {};
  for (const { id, aboard } of roster) {
    const unit = units[id];
    // One whose vehicle is still on its way waits with it.
    if (!aboard || !unit) continue;
    passengers[id] = { ...aboard, unit };
    delete units[id];
  }
  return Object.keys(passengers).length > 0
    ? { ...state, ...withPassengers({ units }, passengers) }
    : state;
}

/** Takes a unit off the board and into its carrier. */
export function applyUnitBoarded(
  state: IGameState,
  { unitId, carrierId, room, space }: IUnitBoardedPayload,
): IGameState {
  const { [unitId]: unit, ...units } = state.units;
  if (!unit || !units[carrierId]) return state;
  return withPassengers(
    { ...state, units },
    { ...state.passengers, [unitId]: { carrierId, room, space, unit } },
  );
}

/**
 * Puts a unit back on the board. It has not moved, and it neither moves nor
 * shoots this turn (MegaMek 48fcb2f64, Entity.java:10785).
 */
export function applyUnitGotOff(
  state: IGameState,
  { unitId, position, facing }: IUnitGotOffPayload,
): IGameState {
  const { [unitId]: aboard, ...others } = state.passengers ?? {};
  if (!aboard) return state;
  const unit: IUnitGameState = {
    ...aboard.unit,
    position,
    facing,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    gotOffThisTurn: true,
  };
  return withPassengers(
    { ...state, units: { ...state.units, [unitId]: unit } },
    others,
  );
}

/**
 * Applies `reduce` with the passengers among the units, then takes them out
 * again. One that is destroyed or has left the battle stays among the units,
 * in the hex of its carrier, where a lost unit is looked for.
 */
export function reduceWithPassengers(
  state: IGameState,
  reduce: (state: IGameState) => IGameState,
): IGameState {
  const { passengers } = state;
  if (!passengers) return reduce(state);
  const aboard = Object.entries(passengers);
  const next = reduce({
    ...state,
    units: {
      ...state.units,
      ...Object.fromEntries(aboard.map(([id, { unit }]) => [id, unit])),
    },
  });
  const units = { ...next.units };
  const still: Record<string, IPassenger> = {};
  for (const [id, passenger] of aboard) {
    const unit = units[id];
    if (!unit) continue;
    if (getUnitOperability(unit).onField) {
      delete units[id];
      still[id] = { ...passenger, unit };
    } else {
      const { position, retreatTargetEdge } =
        units[passenger.carrierId] ?? unit;
      units[id] = {
        ...unit,
        position,
        // It leaves over the edge its carrier made for.
        ...(unit.hasRetreated && { retreatTargetEdge }),
      };
    }
  }
  return withPassengers({ ...next, units }, still);
}
