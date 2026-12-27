import {
  GameEventType,
  GamePhase,
  type IFacingChangedPayload,
  type IGameEvent,
  type IMovementEnhancementActivatedPayload,
  type IMovementLockedPayload,
  type IRuntimeMovementStateChangedPayload,
  type MovementEnhancementActivationKind,
} from '@/types/gameplay';

import type {
  GameplayEventContextArgs,
  IGameplayEventContext,
} from './eventContext';

import { createEventBase } from './base';

export {
  createGoProneMovementDeclaredEvent,
  createMovementDeclaredEvent,
} from './movementDeclared';
export type { IMovementDeclaredEventOptions } from './movementDeclared';
export { createMovementInvalidEvent } from './movementInvalid';

export function createMovementEnhancementActivatedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  enhancement: MovementEnhancementActivationKind,
): IGameEvent {
  const payload: IMovementEnhancementActivatedPayload = {
    unitId,
    enhancement,
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MovementEnhancementActivated,
      turn,
      GamePhase.Movement,
      unitId,
    ),
    payload,
  };
}

interface ICreateFacingChangedEventInput extends IGameplayEventContext {
  readonly payload: Omit<IFacingChangedPayload, 'unitId'>;
}

type FacingChangedEventArgs = [
  ...GameplayEventContextArgs,
  payload: Omit<IFacingChangedPayload, 'unitId'>,
];

function normalizeFacingChangedEventInput(
  args: [ICreateFacingChangedEventInput] | FacingChangedEventArgs,
): ICreateFacingChangedEventInput {
  if (args.length === 1) return args[0];

  const [gameId, sequence, turn, phase, unitId, payload] = args;
  return { gameId, sequence, turn, phase, unitId, payload };
}

export function createFacingChangedEvent(
  ...args: [ICreateFacingChangedEventInput] | FacingChangedEventArgs
): IGameEvent {
  const eventInput = normalizeFacingChangedEventInput(args);
  const facingPayload: IFacingChangedPayload = {
    unitId: eventInput.unitId,
    ...eventInput.payload,
  };

  return {
    ...createEventBase(
      eventInput.gameId,
      eventInput.sequence,
      GameEventType.FacingChanged,
      eventInput.turn,
      eventInput.phase,
      eventInput.unitId,
    ),
    payload: facingPayload,
  };
}

export function createMovementLockedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
): IGameEvent {
  const payload: IMovementLockedPayload = { unitId };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MovementLocked,
      turn,
      GamePhase.Movement,
      unitId,
    ),
    payload,
  };
}

export function createRuntimeMovementStateChangedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
): IGameEvent {
  const payload: IRuntimeMovementStateChangedPayload = {
    unitId,
    ...patch,
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.RuntimeMovementStateChanged,
      turn,
      GamePhase.Movement,
      unitId,
    ),
    payload,
  };
}
