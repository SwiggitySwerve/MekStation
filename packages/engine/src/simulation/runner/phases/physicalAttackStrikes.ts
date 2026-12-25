import {
  GameEventType,
  type IGameEvent,
  type IGameState,
  type IHexAttackDeclaredPayload,
} from '@/types/gameplay';
import { resolveBuildingStrikes } from '@/utils/gameplay/buildingStrike';
import { isStrikeId } from '@/utils/gameplay/buildingStrikeOrder';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';

import {
  applyRunnerCombatLog,
  type IRunnerFallContext,
  runnerSession,
} from './runnerUnitFall';

/** Who ordered a strike at a building with its fire this turn. */
export function buildingStrikers(
  events: readonly IGameEvent[],
  turn: number,
): readonly string[] {
  return events.flatMap((event) => {
    if (event.turn !== turn || event.type !== GameEventType.HexAttackDeclared)
      return [];
    const { attackerId, weaponAttacks } =
      event.payload as IHexAttackDeclaredPayload;
    return weaponAttacks.some(({ weaponId }) => isStrikeId(weaponId))
      ? [attackerId]
      : [];
  });
}

/** The strikes at buildings, before the melee declared in this phase. */
export function resolveRunnerBuildingStrikes(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: () => number,
): IGameState {
  if (buildingStrikers(context.events, state.turn).length === 0) return state;
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    resolveBuildingStrikes(
      runnerSession(log),
      new Map(),
      diceRollerFromD6(d6Roller),
      context.grid,
    ).events.slice(log.events.length),
  );
}
