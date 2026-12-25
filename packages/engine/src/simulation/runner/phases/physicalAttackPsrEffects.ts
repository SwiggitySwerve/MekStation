import type { IGameState } from '@/types/gameplay';

import { createPushedAsidePSR } from '@/utils/gameplay/pilotingSkillRolls';

import type {
  PhysicalAttackResolutionOptions,
  PhysicalDisplacement,
} from './physicalAttackResolutionTypes';

import {
  attackerHitPSRForAttack,
  attackerMissPSRForAttack,
  queuePendingPSR,
  targetPSRForAttack,
} from './physicalAttackPsr';

export function queuePhysicalAttackPSRs(
  options: PhysicalAttackResolutionOptions & {
    readonly dfaMissFallApplies: boolean;
    readonly chargeHitDisplacementBlocked: boolean;
    readonly displacements: readonly PhysicalDisplacement[];
    readonly impossibleDisplacementDestroyedUnitId?: string;
  },
): IGameState {
  let currentState = queueTargetPhysicalAttackPSR(options);
  currentState = queueAttackerPhysicalHitPSR({
    ...options,
    state: currentState,
  });
  currentState = queueAttackerPhysicalMissPSR({
    ...options,
    state: currentState,
  });
  return queuePushedAsidePSRs({
    ...options,
    state: currentState,
  });
}

function queueTargetPhysicalAttackPSR(
  options: PhysicalAttackResolutionOptions & {
    readonly chargeHitDisplacementBlocked: boolean;
    readonly impossibleDisplacementDestroyedUnitId?: string;
  },
): IGameState {
  if (
    !options.result.hit ||
    !options.result.targetPSR ||
    options.impossibleDisplacementDestroyedUnitId === options.target.id ||
    options.chargeHitDisplacementBlocked
  ) {
    return options.state;
  }
  const psr = targetPSRForAttack(options.attackType, options.target.id);
  return psr
    ? queuePendingPSR(options.state, options.target.id, psr)
    : options.state;
}

function queueAttackerPhysicalHitPSR(
  options: PhysicalAttackResolutionOptions & {
    readonly chargeHitDisplacementBlocked: boolean;
  },
): IGameState {
  if (
    !options.result.hit ||
    !options.result.attackerPSR ||
    options.chargeHitDisplacementBlocked
  ) {
    return options.state;
  }
  const psr = attackerHitPSRForAttack(
    options.attackType,
    options.unitId,
    options.result,
  );
  return psr
    ? queuePendingPSR(options.state, options.unitId, psr)
    : options.state;
}

function queueAttackerPhysicalMissPSR(
  options: PhysicalAttackResolutionOptions & {
    readonly dfaMissFallApplies: boolean;
    readonly impossibleDisplacementDestroyedUnitId?: string;
  },
): IGameState {
  if (
    options.result.hit ||
    !options.result.attackerPSR ||
    options.impossibleDisplacementDestroyedUnitId === options.unitId ||
    options.dfaMissFallApplies
  ) {
    return options.state;
  }
  const missed = attackerMissPSRForAttack(
    options.attackType,
    options.unitId,
    options.result,
  );
  const state = queuePendingPSR(options.state, options.unitId, missed);
  return options.result.attackerGripPSR
    ? queuePendingPSR(state, options.unitId, {
        ...missed,
        additionalModifier: 0,
      })
    : state;
}

function queuePushedAsidePSRs(
  options: PhysicalAttackResolutionOptions & {
    readonly displacements: readonly PhysicalDisplacement[];
  },
): IGameState {
  return options.displacements.reduce((state, displacement) => {
    const psr = createPushedAsidePSR(displacement);
    return psr ? queuePendingPSR(state, displacement.unitId, psr) : state;
  }, options.state);
}
