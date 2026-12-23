import type { IGameState } from '@/types/gameplay';

import {
  dfaMissFall,
  shovedUnitFall,
} from '@/utils/gameplay/gameSessionPhysicalFalls';

import type {
  PhysicalAttackResolutionOptions,
  PhysicalDisplacement,
} from './physicalAttackResolutionTypes';

import { DEFAULT_PILOTING } from '../SimulationRunnerConstants';
import { dfaMissDropsAttacker } from './physicalAttackHelpers';
import { applyRunnerUnitFall } from './runnerUnitFall';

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

/** Drop every unit the attack shoved off a ledge, then a missed DFA attacker. */
export function applyPhysicalFalls(
  options: PhysicalAttackResolutionOptions & {
    readonly displacements: readonly PhysicalDisplacement[];
    readonly dfaMissFallApplies: boolean;
  },
): IGameState {
  const { d6Roller, grid, optionalRules, unitId } = options;
  const fallen = (state: IGameState, id: string) => ({
    unit: state.units[id],
    piloting: state.units[id].piloting ?? DEFAULT_PILOTING,
    optionalRules,
    d6Roller,
  });
  let currentState = options.state;
  for (const displacement of options.displacements) {
    if (!grid || !currentState.units[displacement.unitId]) continue;
    const fall = shovedUnitFall(
      fallen(currentState, displacement.unitId),
      displacement,
      unitId,
      grid,
    );
    if (fall) currentState = applyRunnerUnitFall(currentState, options, fall);
  }
  return options.dfaMissFallApplies
    ? applyRunnerUnitFall(
        currentState,
        options,
        dfaMissFall(fallen(currentState, unitId)),
      )
    : currentState;
}
