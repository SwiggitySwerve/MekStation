/**
 * Units that join a battle on a later turn. The opening names the turn
 * (`IGameUnit.arrivesOnTurn`) and the state holds them apart from `units`, so
 * nothing on the board can see, count or shoot them.
 */
import type {
  GameSide,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  IArrivalHexChosenPayload,
  IUnitArrivedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

/** Splits the opening's units into those on the board and those still coming. */
export function holdReinforcements(
  roster: readonly Pick<IGameUnit, 'id' | 'arrivesOnTurn'>[],
  units: Readonly<Record<string, IUnitGameState>>,
): Pick<IGameState, 'units' | 'reinforcements'> {
  const turns = new Map(
    roster.flatMap(({ id, arrivesOnTurn }) =>
      arrivesOnTurn === undefined ? [] : [[id, arrivesOnTurn] as const],
    ),
  );
  if (turns.size === 0) return { units };
  const entries = Object.entries(units);
  return {
    units: Object.fromEntries(entries.filter(([id]) => !turns.has(id))),
    reinforcements: Object.fromEntries(
      entries.flatMap(([id, unit]) => {
        const turn = turns.get(id);
        return turn === undefined ? [] : [[id, { turn, unit }]];
      }),
    ),
  };
}

type Roster = Pick<IGameState, 'units' | 'reinforcements' | 'passengers'>;

/** A unit of the battle: on the board, aboard another or still on its way. */
export const battleUnit = (
  { units, reinforcements, passengers }: Roster,
  unitId: string,
): IUnitGameState | undefined =>
  units[unitId] ?? passengers?.[unitId]?.unit ?? reinforcements?.[unitId]?.unit;

/** Every unit of the battle, also those aboard another and on their way. */
export function battleUnits({
  units,
  reinforcements,
  passengers,
}: Roster): IGameState['units'] {
  if (!reinforcements && !passengers) return units;
  return {
    ...units,
    ...Object.fromEntries(
      Object.entries({ ...passengers, ...reinforcements }).map(
        ([id, { unit }]) => [id, unit],
      ),
    ),
  };
}

/**
 * Whether a side still has units coming. It is not beaten until they have
 * fought: MegaMek counts undeployed units as alive (`Game.java:777-789`).
 */
export function hasReinforcementsComing(
  state: Pick<IGameState, 'reinforcements'>,
  side: `${GameSide}`,
): boolean {
  return Object.values(state.reinforcements ?? {}).some(
    ({ unit }) => `${unit.side}` === side,
  );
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
 * Puts an arriving unit on the board as it was held. With `fromArrival` its
 * crew's fatigue counts from the next round: MegaMek counts at the start of a
 * round, and only units on the map (Entity.java:8224).
 */
export function applyUnitArrived(
  state: IGameState,
  { unitId, position, facing }: IUnitArrivedPayload,
): IGameState {
  const held = state.reinforcements?.[unitId];
  if (!held) return state;
  const { [unitId]: _arrived, ...waiting } = state.reinforcements ?? {};
  const { reinforcements: _held, ...rest } = state;
  const { crewFatigue } = held.unit;
  const unit: IUnitGameState = {
    ...held.unit,
    ...(crewFatigue?.fromArrival && {
      crewFatigue: { ...crewFatigue, round: 0 },
    }),
    position,
    facing,
  };
  return {
    ...rest,
    units: { ...state.units, [unitId]: unit },
    ...(Object.keys(waiting).length > 0 ? { reinforcements: waiting } : {}),
  };
}
