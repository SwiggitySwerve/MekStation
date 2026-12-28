import {
  GameEventType,
  type IGameSession,
  type IGameEvent,
  type IUnitControlChangedPayload,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

type ICreateUnitControlChangedEventInput = IGameplayEventContext &
  IUnitControlChangedPayload;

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
