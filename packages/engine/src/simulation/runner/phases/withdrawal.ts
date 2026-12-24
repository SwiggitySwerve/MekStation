import type { IGameConfig, IGameState } from '@/types/gameplay';

import { applyEvent } from '@/utils/gameplay/gameState';
import {
  forcedWithdrawalApplies,
  runMoraleAndWithdrawalPass,
} from '@/utils/gameplay/morale';

import { type IRunnerFallContext, runnerCombatLog } from './runnerUnitFall';

/**
 * Let the shared rule move morale, make units withdraw and take those that
 * reached their edge off the map. Without forced withdrawal nothing happens.
 */
export function runWithdrawalPhase(
  state: IGameState,
  context: IRunnerFallContext,
  config: IGameConfig,
): IGameState {
  if (!forcedWithdrawalApplies(config)) return state;
  const log = { ...runnerCombatLog(state, context), config };
  const written = runMoraleAndWithdrawalPass(log).events.slice(
    context.events.length,
  );
  context.events.push(...written);
  return written.reduce(applyEvent, state);
}
