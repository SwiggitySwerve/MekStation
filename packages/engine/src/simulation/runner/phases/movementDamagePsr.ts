import {
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IPendingPSR,
  MovementType,
} from '@/types/gameplay';
import { createPSRTriggeredEvent } from '@/utils/gameplay/gameEvents/statusChecks';
import {
  planRunningWithDamagePSR,
  type IRunningDamageContextOptions,
} from '@/utils/gameplay/movement/runningDamagePsr';

import { queuePendingPSR } from './physicalAttackPsr';

type MovementDamageStep = {
  readonly kind: string;
  readonly index: number;
};

export interface IQueueMovementDamagePSRsOptions extends IRunningDamageContextOptions {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  movementType: MovementType;
  steps: readonly MovementDamageStep[];
}

export function queueMovementDamagePSRs(
  options: IQueueMovementDamagePSRsOptions,
): IGameState {
  const {
    convertingNow,
    events,
    gameId,
    mekLegProfile,
    movementMode,
    movementType,
    standUpLegProfile,
    steps,
    unitHeightProfile,
    unitId,
  } = options;
  let currentState = options.currentState;
  const psrs = movementDamagePSRsForUnit(
    currentState,
    unitId,
    movementType,
    steps,
    {
      movementMode,
      unitHeightProfile,
      mekLegProfile,
      standUpLegProfile,
      convertingNow,
    },
  );

  for (const psr of psrs) {
    currentState = queuePendingPSR(currentState, unitId, psr);
    events.push(
      createPSRTriggeredEvent(
        gameId,
        events.length,
        currentState.turn,
        GamePhase.Movement,
        unitId,
        psr.reason,
        psr.additionalModifier,
        psr.triggerSource,
        currentState.units[unitId]?.piloting,
        psr.reasonCode,
      ),
    );
  }

  return currentState;
}

function movementDamagePSRsForUnit(
  state: IGameState,
  unitId: string,
  movementType: MovementType,
  steps: readonly MovementDamageStep[],
  context: IRunningDamageContextOptions,
): readonly IPendingPSR[] {
  const psr = planRunningWithDamagePSR({
    unitId,
    unit: state.units[unitId],
    movementType,
    steps,
    movementMode: context.movementMode,
    unitHeightProfile: context.unitHeightProfile,
    mekLegProfile: context.mekLegProfile,
    standUpLegProfile: context.standUpLegProfile,
    convertingNow: context.convertingNow,
  });
  return psr ? [psr] : [];
}
