/**
 * Units that join a battle on a later turn. The opening names the turn
 * (`IGameUnit.arrivesOnTurn`) and the state holds them apart from `units`, so
 * nothing on the board can see, count or shoot them.
 */
import type {
  GameSide,
  IGameState,
  IGameUnit,
  IPassenger,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  IArrivalHexChosenPayload,
  IUnitArrivedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import { withPassengers } from './passengerState';

/** Splits the opening's units into those on the board and those still coming. */
export function holdReinforcements(
  roster: readonly Pick<IGameUnit, 'id' | 'arrivesOnTurn' | 'aboard'>[],
  units: Readonly<Record<string, IUnitGameState>>,
): Pick<IGameState, 'units' | 'reinforcements'> {
  const turns = new Map(
    roster.flatMap(({ id, arrivesOnTurn: turn, aboard }) =>
      turn === undefined
        ? []
        : [[id, { turn, ...(aboard && { aboard }) }] as const],
    ),
  );
  if (turns.size === 0) return { units };
  const entries = Object.entries(units);
  return {
    units: Object.fromEntries(entries.filter(([id]) => !turns.has(id))),
    reinforcements: Object.fromEntries(
      entries.flatMap(([id, unit]) => {
        const due = turns.get(id);
        return due === undefined ? [] : [[id, { ...due, unit }]];
      }),
    ),
  };
}

type Roster = Pick<
  IGameState,
  'units' | 'reinforcements' | 'passengers' | 'below'
>;

/** A unit of the battle: on the board, aboard another, in a tunnel or on its way. */
export const battleUnit = (
  { units, reinforcements, passengers, below }: Roster,
  unitId: string,
): IUnitGameState | undefined =>
  units[unitId] ??
  (passengers?.[unitId] ?? below?.[unitId] ?? reinforcements?.[unitId])?.unit;

/** Every unit of the battle, also those aboard, in tunnels and on their way. */
export function battleUnits({
  units,
  reinforcements,
  passengers,
  below,
}: Roster): IGameState['units'] {
  if (!reinforcements && !passengers && !below) return units;
  return {
    ...units,
    ...Object.fromEntries(
      Object.entries({ ...passengers, ...below, ...reinforcements }).map(
        ([id, { unit }]) => [id, unit],
      ),
    ),
  };
}

/**
 * Whether a side still has units coming, from off the map or out of a tunnel. It
 * is not beaten until they have fought: MegaMek counts undeployed units as alive
 * (`Game.java:777-789`).
 */
export function hasReinforcementsComing(
  { reinforcements, below }: Pick<IGameState, 'reinforcements' | 'below'>,
  side: `${GameSide}`,
): boolean {
  return [
    ...Object.values(reinforcements ?? {}),
    ...Object.values(below ?? {}),
  ].some(({ unit }) => `${unit.side}` === side);
}

/** Keeps the hex with the unit until it arrives; null forgets it. */
export function applyArrivalHexChosen(
  state: IGameState,
  { unitId, hex }: IArrivalHexChosenPayload,
): IGameState {
  const held = state.reinforcements?.[unitId];
  if (!held) return state;
  const { hex: _former, ...rest } = held;
  return {
    ...state,
    reinforcements: {
      ...state.reinforcements,
      [unitId]: hex ? { ...rest, hex } : rest,
    },
  };
}

/**
 * The unit as it comes onto the map. With `fromArrival` its crew's fatigue
 * counts from the next round: MegaMek counts at the start of a round, and only
 * units on the map (Entity.java:8224).
 */
function justArrived(unit: IUnitGameState): IUnitGameState {
  const { crewFatigue } = unit;
  return crewFatigue?.fromArrival
    ? { ...unit, crewFatigue: { ...crewFatigue, round: 0 } }
    : unit;
}

/** Puts an arriving unit on the board as it was held, with who rides in it. */
export function applyUnitArrived(
  state: IGameState,
  { unitId, position, facing }: IUnitArrivedPayload,
): IGameState {
  const held = state.reinforcements?.[unitId];
  if (!held) return state;
  const waiting = { ...state.reinforcements };
  delete waiting[unitId];
  const aboard: Record<string, IPassenger> = {};
  for (const [id, { unit, aboard: place }] of Object.entries(waiting)) {
    if (place?.carrierId !== unitId) continue;
    aboard[id] = { ...place, unit: justArrived(unit) };
    delete waiting[id];
  }
  const { reinforcements: _held, ...rest } = state;
  return withPassengers(
    {
      ...rest,
      units: {
        ...state.units,
        [unitId]: { ...justArrived(held.unit), position, facing },
      },
      ...(Object.keys(waiting).length > 0 ? { reinforcements: waiting } : {}),
    },
    { ...state.passengers, ...aboard },
  );
}
