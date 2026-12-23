import type { IGameEvent, IGameState } from '@/types/gameplay';

import { controlRollEvents } from '@/utils/gameplay/gameSessionControlRolls';
import { applyEvent } from '@/utils/gameplay/gameState';

import type { SeededRandom } from '../../core/SeededRandom';

import { createD6Roller } from './utils';

/** The End phase control rolls of the simulator's aircraft. */
export function runControlRollPhase(options: {
  readonly state: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly random: SeededRandom;
}): IGameState {
  const { state, events, gameId, random } = options;
  let next = state;
  for (const event of controlRollEvents(
    { gameId, turn: state.turn, units: state.units },
    events,
    createD6Roller(random),
  )) {
    events.push(event);
    next = applyEvent(next, event);
  }
  return next;
}
