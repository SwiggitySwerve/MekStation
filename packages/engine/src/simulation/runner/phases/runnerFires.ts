import type { IGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  collapseBuildings,
  collapsedSince,
} from '@/utils/gameplay/buildingCollapse';
import { type D6Roller } from '@/utils/gameplay/diceTypes';
import { endTurnFires, lightStrayFires } from '@/utils/gameplay/hexFire';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';
import { burnUnitsInFire } from '@/utils/gameplay/unitsInFire';

import { applyNativeRunnerEvents } from '../SimulationRunner.nativeUnits';
import {
  applyRunnerCombatLog,
  type IRunnerFallContext,
  runnerCombatLog,
} from './runnerUnitFall';

/**
 * Fire and smoke in the simulator, by the rules of a player's battle: after
 * movement units in a fire may burn; after the weapon fire, shots that missed may light a hex; at the end of the turn fires
 * spread and make smoke. Without Starting Fires neither draws a die.
 */
export function runFires(
  state: IGameState,
  context: IRunnerFallContext,
  when: 'movementEnd' | 'weaponFire' | 'turnEnd',
  d6Roller: D6Roller,
): IGameState {
  const rule = {
    movementEnd: burnUnitsInFire,
    weaponFire: lightStrayFires,
    turnEnd: endTurnFires,
  }[when];
  const log: ICombatLog = runnerCombatLog(state, context);
  const written = rule(log, d6Roller, context.grid).events.slice(
    log.events.length,
  );
  if (!written.length) return state;
  const after = applyNativeRunnerEvents(state, context.events, written);
  if (context.grid)
    applyTerrainOverridesToGrid(context.grid, after.terrainOverrides);
  return after;
}

/**
 * Drop the buildings lost since the event at index `since` on whoever is in
 * them, by the rule of a player's battle.
 */
export function runCollapses(
  state: IGameState,
  context: IRunnerFallContext,
  since: number,
  d6Roller: D6Roller,
): IGameState {
  if (collapsedSince(context.events, since).length === 0) return state;
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    collapseBuildings(log, since, d6Roller, context.grid).events.slice(
      log.events.length,
    ),
  );
}
