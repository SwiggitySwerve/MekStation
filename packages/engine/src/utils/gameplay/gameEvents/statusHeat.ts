import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHeatPayload,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

export interface ICreateHeatGeneratedEventInput extends IGameplayEventContext {
  readonly amount: number;
  readonly source: IHeatPayload['source'];
  readonly newTotal: number;
}

export function createHeatGeneratedEvent(
  input: ICreateHeatGeneratedEventInput | string,
  ...legacy:
    | []
    | [
        sequence: number,
        turn: number,
        phase: GamePhase,
        unitId: string,
        amount: number,
        source: IHeatPayload['source'],
        newTotal: number,
      ]
): IGameEvent {
  const [sequence, turn, phase, unitId, amount, source, newTotal] = legacy as [
    number,
    number,
    GamePhase,
    string,
    number,
    IHeatPayload['source'],
    number,
  ];
  const eventInput =
    typeof input !== 'string'
      ? input
      : {
          gameId: input,
          sequence,
          turn,
          phase,
          unitId,
          amount,
          source,
          newTotal,
        };
  return {
    ...createEventBase(
      eventInput.gameId,
      eventInput.sequence,
      GameEventType.HeatGenerated,
      eventInput.turn,
      eventInput.phase,
      eventInput.unitId,
    ),
    payload: {
      unitId: eventInput.unitId,
      amount: eventInput.amount,
      source: eventInput.source,
      newTotal: eventInput.newTotal,
    },
  };
}

export function createHeatDissipatedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  amount: number,
  newTotal: number,
  breakdown?: IHeatPayload['breakdown'],
): IGameEvent {
  const payload: IHeatPayload = {
    unitId,
    amount: -Math.abs(amount),
    source: 'dissipation',
    newTotal,
    ...(breakdown ? { breakdown } : {}),
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.HeatDissipated,
      turn,
      GamePhase.Heat,
      unitId,
    ),
    payload,
  };
}
