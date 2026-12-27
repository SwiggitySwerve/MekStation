import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHeatPayload,
} from '@/types/gameplay';

import type {
  GameplayEventContextArgs,
  IGameplayEventContext,
} from './eventContext';

import { createEventBase } from './base';
import { createStatusCheckEvent } from './statusChecksCommon';

export interface ICreateHeatGeneratedEventInput
  extends
    IGameplayEventContext,
    Pick<IHeatPayload, 'amount' | 'source' | 'newTotal'> {}

type HeatGeneratedEventArgs = [
  ...GameplayEventContextArgs,
  amount: number,
  source: IHeatPayload['source'],
  newTotal: number,
];

function normalizeHeatGeneratedEventInput(
  args: [ICreateHeatGeneratedEventInput] | HeatGeneratedEventArgs,
): ICreateHeatGeneratedEventInput {
  if (args.length === 1) return args[0];

  const [gameId, sequence, turn, phase, unitId, amount, source, newTotal] =
    args;
  return {
    gameId,
    sequence,
    turn,
    phase,
    unitId,
    amount,
    source,
    newTotal,
  };
}

export function createHeatGeneratedEvent(
  ...args: [ICreateHeatGeneratedEventInput] | HeatGeneratedEventArgs
): IGameEvent {
  const eventInput = normalizeHeatGeneratedEventInput(args);
  return createStatusCheckEvent(GameEventType.HeatGenerated, eventInput, {
    unitId: eventInput.unitId,
    amount: eventInput.amount,
    source: eventInput.source,
    newTotal: eventInput.newTotal,
  });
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
