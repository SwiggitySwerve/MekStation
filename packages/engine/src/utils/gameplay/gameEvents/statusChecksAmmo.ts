import {
  GameEventType,
  type GamePhase,
  type IAmmoConsumedPayload,
  type IGameEvent,
} from '@/types/gameplay';

import * as statusCheckCommon from './statusChecksCommon';

export function createAmmoConsumedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  binId: string,
  weaponType: string,
  roundsConsumed: number,
  roundsRemaining: number,
): IGameEvent {
  const payload: IAmmoConsumedPayload = {
    unitId,
    binId,
    weaponType,
    roundsConsumed,
    roundsRemaining,
  };

  return statusCheckCommon.createStatusCheckEvent(
    GameEventType.AmmoConsumed,
    { gameId, sequence, turn, phase, unitId },
    payload,
  );
}
