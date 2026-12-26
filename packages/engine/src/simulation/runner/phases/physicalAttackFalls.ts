import type { IFallOnUnit, IGameState } from '@/types/gameplay';

import { fallOnUnitEvents } from '@/utils/gameplay/fallOnUnit';
import { breakWallsOfShoves } from '@/utils/gameplay/gameSessionForcedWall';
import { dfaMissDropsAttacker } from '@/utils/gameplay/gameSessionPhysicalDisplacement';
import {
  dfaMissFall,
  shovedUnitFall,
} from '@/utils/gameplay/gameSessionPhysicalFalls';
import { entryAt } from '@/utils/indexed';

import type {
  PhysicalAttackResolutionOptions,
  PhysicalDisplacement,
} from './physicalAttackResolutionTypes';

import { DEFAULT_PILOTING } from '../SimulationRunnerConstants';
import {
  applyRunnerCombatLog,
  applyRunnerUnitFall,
  runnerSession,
} from './runnerUnitFall';

export function physicalDfaMissFallApplies(
  options: PhysicalAttackResolutionOptions & {
    readonly displacements: readonly PhysicalDisplacement[];
    readonly impossibleDisplacementDestroyedUnitId?: string;
  },
): boolean {
  return (
    !options.result.hit &&
    options.attackType === 'dfa' &&
    options.impossibleDisplacementDestroyedUnitId !== options.unitId &&
    dfaMissDropsAttacker(options.displacements, options.unitId)
  );
}

/**
 * Drop every unit the attack shoved off a ledge, take the others through the
 * walls they were shoved into, then drop a missed DFA attacker.
 */
export function applyPhysicalFalls(
  options: PhysicalAttackResolutionOptions & {
    readonly displacements: readonly PhysicalDisplacement[];
    readonly fallsOnUnits: readonly IFallOnUnit[];
    readonly dfaMissFallApplies: boolean;
  },
): IGameState {
  const { d6Roller, grid, optionalRules, unitId } = options;
  const fallen = (state: IGameState, id: string) => {
    const unit = entryAt(state.units, id);
    return {
      unit,
      piloting: unit.piloting ?? DEFAULT_PILOTING,
      optionalRules,
      d6Roller,
    };
  };
  let currentState = options.state;
  for (const displacement of options.displacements) {
    if (!grid || !currentState.units[displacement.unitId]) continue;
    const onUnit = options.fallsOnUnits.find(
      (fall) => fall.unitId === displacement.unitId,
    );
    if (onUnit) {
      currentState = applyRunnerCombatLog(
        currentState,
        options,
        onUnit.targetId,
        (log) => fallOnUnitEvents(log, onUnit, { d6Roller, grid }),
      );
    }
    const fall = shovedUnitFall(
      fallen(currentState, displacement.unitId),
      displacement,
      unitId,
      grid,
      onUnit,
    );
    if (fall) currentState = applyRunnerUnitFall(currentState, options, fall);
  }
  if (options.displacements.length > 0) {
    currentState = applyRunnerCombatLog(
      currentState,
      options,
      Object.keys(currentState.units),
      (log) =>
        breakWallsOfShoves(runnerSession(log), {
          displacements: options.displacements,
          moverId: unitId,
          grid,
          d6Roller,
          phase: currentState.phase,
        }).events.slice(log.events.length),
    );
  }
  return options.dfaMissFallApplies
    ? applyRunnerUnitFall(
        currentState,
        options,
        dfaMissFall(fallen(currentState, unitId)),
      )
    : currentState;
}
