import {
  GameEventType,
  type GamePhase,
  type IGameSession,
  type IGameEvent,
  type IUnitControlChangedPayload,
} from '@/types/gameplay';

import { createEventBase } from './base';

interface ICreateUnitControlChangedEventInput extends IUnitControlChangedPayload {
  readonly gameId: string;
  readonly sequence: number;
  readonly turn: number;
  readonly phase: GamePhase;
}

/** Builds the event that names a unit's new commander in a shared battle. */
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

/** A public change of device, with no unit, player id or device details. */
export function createPlayerDeviceChangedEvent(
  { id, events, currentState }: IGameSession,
  displayName: string,
): IGameEvent {
  return {
    ...createEventBase(
      id,
      events.length,
      GameEventType.PlayerDeviceChanged,
      currentState.turn,
      currentState.phase,
    ),
    payload: { displayName },
  };
}
