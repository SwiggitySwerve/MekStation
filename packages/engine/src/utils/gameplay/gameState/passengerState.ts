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

/** The state with these passengers, and without the field when none is left. */
function withPassengers(
  { passengers: _former, ...state }: IGameState,
  passengers: Readonly<Record<string, IPassenger>>,
): IGameState {
  return Object.keys(passengers).length > 0 ? { ...state, passengers } : state;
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
      const { position } = units[passenger.carrierId] ?? unit;
      units[id] = { ...unit, position };
    }
  }
  return withPassengers({ ...next, units }, still);
}
