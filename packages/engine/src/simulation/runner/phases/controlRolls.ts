import type { IGameState } from '@/types/gameplay';

import { rollSessionControlRolls } from '@/utils/gameplay/gameSessionControlRolls';

import type { SeededRandom } from '../../core/SeededRandom';

import {
  applyRunnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';
import { createD6Roller } from './utils';

/** The End phase of the simulator's aircraft, by the rule of a played battle. */
export function runControlRollPhase(
  options: IRunnerFallContext & {
    readonly state: IGameState;
    readonly random: SeededRandom;
  },
): IGameState {
  const { state, random, grid } = options;
  const aircraft = Object.values(state.units).some(
    ({ combatState }) => combatState?.kind === 'aero',
  );
  if (!aircraft) return state;
  return applyRunnerCombatLog(state, options, Object.keys(state.units), (log) =>
    rollSessionControlRolls(log, createD6Roller(random), grid).events.slice(
      log.events.length,
    ),
  );
}
