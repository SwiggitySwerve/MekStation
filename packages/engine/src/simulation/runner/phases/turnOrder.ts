/**
 * Initiative and turn order in the automatic simulator, from the owners a
 * player's battle uses.
 */
import { GamePhase, type IGameState } from '@/types/gameplay';
import { getPhaseActivationOrder } from '@/utils/gameplay/gameSessionActivation';
import { rollInitiative } from '@/utils/gameplay/turnSequence';

import { type IRunnerFallContext, runnerCombatLog } from './runnerUnitFall';

/** Roll the turn's initiative, log it and set which side acts first. */
export function runInitiativePhase(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: () => number,
): IGameState {
  const log = runnerCombatLog(
    { ...state, phase: GamePhase.Initiative },
    context,
  );
  const rolled = rollInitiative(log, undefined, d6Roller);
  context.events.push(...rolled.events.slice(log.events.length));
  return rolled.currentState;
}

/**
 * The units that act in this state's phase: one a side in turn, the side the
 * initiative put first leading, and the larger side's surplus last.
 */
export function runnerTurnOrder(
  state: IGameState,
  actors: readonly IGameState['units'][string][] = Object.values(state.units),
): readonly string[] {
  return getPhaseActivationOrder({
    currentState: state,
    events: [],
    units: actors,
  });
}
