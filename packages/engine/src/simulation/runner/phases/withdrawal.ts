import type { GamePhase, IGameConfig, IGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { withAbandonedUnits } from '@/engine/aiAbandon';
import { withRetreats } from '@/engine/GameEngine.retreat';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  forcedWithdrawalApplies,
  runMoraleAndWithdrawalPass,
} from '@/utils/gameplay/morale';
import { applyWithdrawalEdgeExits } from '@/utils/gameplay/morale/withdrawalProcessing';

import type { IAIPlayer } from '../../ai/IAIPlayer';

import { type IRunnerFallContext, runnerCombatLog } from './runnerUnitFall';
import { resetPhaseDamage } from './utils';

/** The state after what `rule` adds to the battle's log. */
function afterRule(
  state: IGameState,
  context: IRunnerFallContext,
  config: IGameConfig,
  rule: (log: ICombatLog) => ICombatLog,
): IGameState {
  const log = { ...runnerCombatLog(state, context), config };
  const written = rule(log).events.slice(context.events.length);
  context.events.push(...written);
  return written.reduce(applyEvent, state);
}

/**
 * Take the units that reached their edge off the map. With forced withdrawal
 * the shared rule first moves morale and makes units withdraw.
 */
export function runWithdrawalPhase(
  state: IGameState,
  context: IRunnerFallContext,
  config: IGameConfig,
): IGameState {
  return afterRule(
    state,
    context,
    config,
    forcedWithdrawalApplies(config)
      ? runMoraleAndWithdrawalPass
      : applyWithdrawalEdgeExits,
  );
}

/**
 * Withdraw the units that were crippled before this phase, and as they move
 * give up those that cannot.
 */
export function runRetreatTriggers(
  state: IGameState,
  phase: GamePhase,
  context: IRunnerFallContext,
  config: IGameConfig,
  botPlayer: IAIPlayer,
  battle: Parameters<typeof withAbandonedUnits>[1] = {},
): IGameState {
  const { length } = context.events;
  const after = afterRule({ ...state, phase }, context, config, (log) =>
    withAbandonedUnits(withRetreats(log, botPlayer), battle),
  );
  // Its first event opens the phase, so the damage of the last one is over.
  return context.events.length > length ? resetPhaseDamage(after) : after;
}
