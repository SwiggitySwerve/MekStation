/** Autocannon jams in a simulated battle, logged as a player's battle logs them. */
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import {
  rollRotaryJams,
  withWeaponJam,
  type WeaponJam,
} from '@/utils/gameplay/autocannonJam';
import { unitAfterOrder } from '@/utils/gameplay/unitOrders';
import { entryAt } from '@/utils/indexed';

import { createGameEvent } from './utils';

export function recordRunnerJam(
  state: IGameState,
  events: IGameEvent[],
  gameId: string,
  unitId: string,
  jam: WeaponJam,
): IGameState {
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.WeaponJamChanged,
      state.turn,
      GamePhase.WeaponAttack,
      { unitId, ...jam },
      unitId,
    ),
  );
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: withWeaponJam(entryAt(state.units, unitId), jam),
    },
  };
}

/** The unit stands still this turn and clears its jam (`unitOrders.ts`). */
export function orderJamCleared(
  state: IGameState,
  events: IGameEvent[],
  gameId: string,
  unitId: string,
): IGameState {
  const order = 'clear-jam';
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.UnitOrderGiven,
      state.turn,
      GamePhase.Movement,
      { unitId, order },
      unitId,
    ),
  );
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: unitAfterOrder(entryAt(state.units, unitId), order),
    },
  };
}

/** Crews that clear a jam roll before any shot (TWGameManager.java:11311). */
export function clearRunnerJams(
  state: IGameState,
  events: IGameEvent[],
  gameId: string,
  d6: D6Roller,
): IGameState {
  return Object.values(state.units).reduce(
    (board, unit) =>
      rollRotaryJams(unit, d6).reduce(
        (next, jam) => recordRunnerJam(next, events, gameId, unit.id, jam),
        board,
      ),
    state,
  );
}
