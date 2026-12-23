import type { IPSRResult } from '@/utils/gameplay/pilotingSkillRolls';

import {
  GameEventType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import {
  buildPsrResolvedPayload,
  projectPsrResolutionTarget,
} from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import type { IRunnerPSRBatchResult } from './psrEdgeRerolls';

import { createGameEvent } from './utils';

interface IPsrEventRuntime {
  readonly events: IGameEvent[];
  readonly gameId: string;
}

function psrResolvedPayload(
  unitId: string,
  psrResult: IPSRResult,
): IGameEvent['payload'] {
  const target = projectPsrResolutionTarget(psrResult);
  const details = {
    roll: psrResult.roll,
    modifiers: psrResult.modifiers.reduce(
      (sum, modifier) => sum + modifier.value,
      0,
    ),
    passed: psrResult.passed,
    ...(psrResult.psr.reasonCode !== undefined
      ? { reasonCode: psrResult.psr.reasonCode }
      : {}),
  };
  const identity = { unitId, reason: psrResult.psr.reason };
  return buildPsrResolvedPayload(target, identity, details);
}

export function emitPsrResolvedEvents(options: {
  readonly runtime: IPsrEventRuntime;
  readonly state: IGameState;
  readonly unitId: string;
  readonly batchResult: IRunnerPSRBatchResult;
}): void {
  const { batchResult, runtime, state, unitId } = options;
  for (const psrResult of batchResult.results) {
    runtime.events.push(
      createGameEvent(
        runtime.gameId,
        runtime.events.length,
        GameEventType.PSRResolved,
        state.turn,
        state.phase,
        psrResolvedPayload(unitId, psrResult),
        unitId,
      ),
    );
  }
}
