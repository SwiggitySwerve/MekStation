import {
  GameEventType,
  type IGameEvent,
  type IPhaseChangedPayload,
  type GamePhase,
} from '@/types/gameplay';

import { createEventBase } from './base';

export function createPhaseChangedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  fromPhase: GamePhase,
  toPhase: GamePhase,
  sweptINarcPods: readonly string[] = [],
  sittingOut: readonly string[] = [],
): IGameEvent {
  const payload: IPhaseChangedPayload = {
    fromPhase,
    toPhase,
    ...(sweptINarcPods.length ? { sweptINarcPods } : {}),
    ...(sittingOut.length ? { sittingOut } : {}),
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.PhaseChanged,
      turn,
      toPhase,
    ),
    payload,
  };
}
