/** @spec openspec/specs/multiplayer-server/spec.md */
import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
  type IUnitControlChangedPayload,
} from '@/types/gameplay';

import { createEventBase } from './base';

export interface ICreateUnitControlChangedEventInput extends IUnitControlChangedPayload {
  readonly gameId: string;
  readonly sequence: number;
  readonly turn: number;
  readonly phase: GamePhase;
}

/** Builds the event that names a co-op mission unit's new commander. */
export function createUnitControlChangedEvent(
  input: ICreateUnitControlChangedEventInput,
): IGameEvent {
  const { gameId, sequence, turn, phase, ...payload } = input;
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.UnitControlChanged,
      turn,
      phase,
      payload.unitId,
    ),
    payload,
  };
}
