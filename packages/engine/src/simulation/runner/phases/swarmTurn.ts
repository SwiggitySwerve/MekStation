/**
 * A swarm through the simulator's turn, by the rules of a player's battle
 * (`battlearmor/swarmSession.ts`) against the runner's own log. No log is
 * built and no die drawn while nothing is attached.
 */
import type { IGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import {
  resolveJumpShakeOff,
  resolveSwarmDamage,
} from '@/utils/gameplay/battlearmor/swarmSession';

import {
  applyRunnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';

function withSwarms(
  state: IGameState,
  context: IRunnerFallContext,
  rule: (log: ICombatLog) => ICombatLog,
): IGameState {
  const attached = Object.values(state.units).flatMap(
    ({ id, swarmedByUnitId }) =>
      swarmedByUnitId === undefined ? [] : [id, swarmedByUnitId],
  );
  return applyRunnerCombatLog(state, context, attached, (log) =>
    rule(log).events.slice(log.events.length),
  );
}

/** What each attached squad does to its host this turn. */
export function applyRunnerSwarmDamage(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
): IGameState {
  return withSwarms(state, context, (log) =>
    resolveSwarmDamage(log, d6Roller, context.grid),
  );
}

/** Swarmed units that jumped try to shake their squads off. */
export function applyRunnerJumpShakeOff(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
): IGameState {
  return withSwarms(state, context, (log) =>
    resolveJumpShakeOff(log, { d6Roller, grid: context.grid }),
  );
}
