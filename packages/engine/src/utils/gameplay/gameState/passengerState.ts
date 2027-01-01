/**
 * Units aboard another. The state holds them apart from `units`, so nothing on
 * the board can see, count, stack with or shoot them. What happens to one (a
 * new turn, a cargo hit, a change of command) goes through the same reducers
 * as for a unit on the board.
 */
import type {
  IBelow,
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

import { passengersOf, type Aboard } from '../transport/passengers';
import { getUnitOperability } from '../unitOperability';
import { withBelow } from './belowState';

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
    cameOffHost: true,
  };
  return withPassengers(
    { ...state, units: { ...state.units, [unitId]: unit } },
    others,
  );
}

/**
 * Applies `reduce` with the passengers and the units in tunnels among the
 * units, then takes them out again. One that is destroyed or has left the battle
 * stays among the units, in the hex of its carrier or of the entrance it went
 * in by, where a lost unit is looked for.
 */
export function reduceWithPassengers(
  state: IGameState,
  reduce: (state: IGameState) => IGameState,
): IGameState {
  const { passengers, below } = state;
  if (!passengers && !below) return reduce(state);
  const aboard = Object.entries(passengers ?? {});
  const under = Object.entries(below ?? {});
  const next = reduce({
    ...state,
    units: {
      ...state.units,
      ...Object.fromEntries(
        [...aboard, ...under].map(([id, { unit }]) => [id, unit]),
      ),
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
  const stillUnder: Record<string, IBelow> = {};
  for (const [id, held] of under) {
    const unit = units[id];
    if (!unit || !getUnitOperability(unit).onField) continue;
    delete units[id];
    stillUnder[id] = { ...held, unit };
  }
  return withBelow(withPassengers({ ...next, units }, still), stillUnder);
}
