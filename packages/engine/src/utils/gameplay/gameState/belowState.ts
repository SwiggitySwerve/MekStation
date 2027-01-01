/**
 * Units in a tunnel. The state holds them apart from `units`, so nothing on the
 * board can see, count, stack with or shoot them. What happens to one (a new
 * turn, a change of command) goes through the same reducers as for a unit on
 * the board: see `reduceWithPassengers`.
 */
import type {
  IBelow,
  IGameState,
} from '@/types/gameplay/GameSessionStateTypes';
import type {
  ITunnelExitChosenPayload,
  IUnitCameUpPayload,
  IUnitWentBelowPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

type Below = Pick<IGameState, 'below'>;

/** The state with these units in tunnels, without the field when none is left. */
export function withBelow<T extends Below>(
  { below: _former, ...state }: T,
  below: Readonly<Record<string, IBelow>>,
): Omit<T, 'below'> & Below {
  return Object.keys(below).length > 0 ? { ...state, below } : state;
}

/** Takes a unit off the board and into the tunnel. */
export function applyUnitWentBelow(
  state: IGameState,
  { unitId, tunnelId, entrance }: IUnitWentBelowPayload,
): IGameState {
  const { [unitId]: unit, ...units } = state.units;
  if (!unit) return state;
  return withBelow(
    { ...state, units },
    {
      ...state.below,
      [unitId]: { tunnelId, entrance, since: state.turn, unit },
    },
  );
}

/** Keeps with a unit below where and when it is to come up. */
export function applyTunnelExitChosen(
  state: IGameState,
  { unitId, exit, due }: ITunnelExitChosenPayload,
): IGameState {
  const held = state.below?.[unitId];
  if (!held) return state;
  return withBelow(state, {
    ...state.below,
    [unitId]: { ...held, comesUp: { exit, due } },
  });
}

/** Puts a unit back on the board as it went in, in the hex the event names. */
export function applyUnitCameUp(
  state: IGameState,
  { unitId, position, facing }: IUnitCameUpPayload,
): IGameState {
  const { [unitId]: held, ...others } = state.below ?? {};
  if (!held) return state;
  return withBelow(
    {
      ...state,
      units: { ...state.units, [unitId]: { ...held.unit, position, facing } },
    },
    others,
  );
}
