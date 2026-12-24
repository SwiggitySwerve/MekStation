import { gearOrderEvent } from '@/engine/aiGearOrders';
import { chooseGearOrders } from '@/simulation/ai/AISwitchedGear';
import { type IGameEvent, type IGameState } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IAIUnitState } from '../../ai/types';

import { applyNativeRunnerEvents } from '../SimulationRunner.nativeUnits';

/**
 * The gear the computer switches in the unit's weapon turn, once it has chosen
 * `attack`: chosen and checked as in a player's battle, then recorded.
 */
export function giveRunnerGearOrders(options: {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly shooter: IAIUnitState;
  readonly enemies: readonly IAIUnitState[];
  readonly attack: IAttackEvent | null;
}): IGameState {
  const { attack, currentState, enemies, events, gameId, shooter } = options;
  const { unitId } = shooter;
  return chooseGearOrders({
    known: currentState,
    unit: entryAt(currentState.units, unitId),
    shooter,
    enemies,
    attack,
  }).reduce((state, order) => {
    const event = gearOrderEvent(
      { id: gameId, currentState: state, events },
      unitId,
      order,
    );
    return event ? applyNativeRunnerEvents(state, events, [event]) : state;
  }, currentState);
}
