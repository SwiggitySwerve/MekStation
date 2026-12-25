import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
  type IShutdownCheckPayload,
  type IStartupAttemptPayload,
} from '@/types/gameplay';

import * as statusCheckCommon from './statusChecksCommon';

interface ICreateShutdownCheckEventInput
  extends statusCheckCommon.IStatusCheckEventContext {
  readonly heatLevel: number;
  readonly targetNumber: number;
  readonly roll: number;
  readonly shutdownOccurred: boolean;
}

export function createShutdownCheckEvent(
  input: ICreateShutdownCheckEventInput,
): IGameEvent {
  const payload: IShutdownCheckPayload = {
    unitId: input.unitId,
    heatLevel: input.heatLevel,
    targetNumber: input.targetNumber,
    roll: input.roll,
    shutdownOccurred: input.shutdownOccurred,
  };

  return statusCheckCommon.createStatusCheckEvent(
    GameEventType.ShutdownCheck,
    input,
    payload,
  );
}

export function createStartupAttemptEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  targetNumber: number,
  roll: number,
  success: boolean,
): IGameEvent {
  const payload: IStartupAttemptPayload = {
    unitId,
    targetNumber,
    roll,
    success,
  };

  return statusCheckCommon.createStatusCheckEvent(
    GameEventType.StartupAttempt,
    { gameId, sequence, turn, phase, unitId },
    payload,
  );
}
