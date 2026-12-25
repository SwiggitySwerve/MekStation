import { getHeatMovementPenalty } from '@/constants/heat';
import {
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IPendingPSR,
  type MovementType,
} from '@/types/gameplay';
import { createPSRTriggeredEvent } from '@/utils/gameplay/gameEvents/statusChecks';
import {
  planRunningWithDamagePSR,
  type IRunningDamageContextOptions,
} from '@/utils/gameplay/movement/runningDamagePsr';
import { planSprintBoosterPSRs } from '@/utils/gameplay/movement/sprint';

import { queuePendingPSR } from './physicalAttackPsr';

type MovementDamageStep = {
  readonly kind: string;
  readonly index: number;
};

interface IQueueMovementDamagePSRsOptions extends IRunningDamageContextOptions {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  movementType: MovementType;
  steps: readonly MovementDamageStep[];
  /** What a sprint's booster rolls read; left out when none can be owed. */
  sprint?: {
    readonly mpUsed: number;
    readonly capability: IMovementCapability;
    readonly grid: IHexGrid;
    readonly destination: IHexCoordinate;
  };
}

/** Queue the rolls owed once the move is over: damage, then sprint boosters. */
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
  const lastStep = steps[steps.length - 1];
  const unit = currentState.units[unitId];
  const psrs = [
    ...movementDamagePSRsForUnit(currentState, unitId, movementType, steps, {
      movementMode,
      unitHeightProfile,
      mekLegProfile,
      standUpLegProfile,
      convertingNow,
    }),
    ...(unit && lastStep && options.sprint
      ? planSprintBoosterPSRs({
          ...options.sprint,
          unitId,
          unit,
          movementType,
          heatPenalty: getHeatMovementPenalty(unit.heat),
          stepIndex: lastStep.index,
        })
      : []),
  ];

  for (const psr of psrs) {
    currentState = queuePendingPSR(currentState, unitId, psr);
    events.push(
      createPSRTriggeredEvent({
        gameId,
        sequence: events.length,
        turn: currentState.turn,
        phase: GamePhase.Movement,
        unitId,
        reason: psr.reason,
        additionalModifier: psr.additionalModifier,
        triggerSource: psr.triggerSource,
        basePilotingSkill: currentState.units[unitId]?.piloting,
        reasonCode: psr.reasonCode,
      }),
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
