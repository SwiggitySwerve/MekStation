import type { IGameState } from '@/types/gameplay';

import { type D6Roller } from '@/utils/gameplay/hitLocation';
import {
  appendImplantReactions,
  implantedLosses,
} from '@/utils/gameplay/suicideImplants';

import {
  applyRunnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';

/**
 * What the dead of implanted platoons set off since event `from`, resolved by
 * the battle session's own rule (`suicideImplants.ts`) against the runner's
 * log. No log is built and no die drawn when none of them lost a trooper.
 */
export function applyRunnerImplantReactions(
  state: IGameState,
  context: IRunnerFallContext,
  from: number,
  d6Roller: D6Roller,
): IGameState {
  const hits = context.events.slice(from);
  if (implantedLosses(state.units, hits).length === 0) return state;
  const after = applyRunnerCombatLog(
    state,
    context,
    Object.keys(state.units),
    (log) =>
      appendImplantReactions(log, hits, {
        d6Roller,
        grid: context.grid,
      }).events.slice(log.events.length),
  );
  return { ...after, phase: state.phase };
}
