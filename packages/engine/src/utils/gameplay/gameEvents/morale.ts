import {
  GameEventType,
  type GamePhase,
  type IForcedWithdrawalTriggeredPayload,
  type IGameEvent,
  type IMoraleShiftedPayload,
  type IWithdrawalDeclaredPayload,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

type ICreateMoraleShiftedEventInput = Omit<IGameplayEventContext, 'unitId'> &
  IMoraleShiftedPayload;

/**
 * Emitted when a
 * side's `battleMorale` changes. `from` / `to` make the event
 * self-describing so replay consumers need not re-fold the log.
 */
export function createMoraleShiftedEvent(
  input: ICreateMoraleShiftedEventInput,
): IGameEvent {
  const payload: IMoraleShiftedPayload = {
    side: input.side,
    from: input.from,
    to: input.to,
    cause: input.cause,
    turn: input.turn,
  };
  return {
    ...createEventBase(
      input.gameId,
      input.sequence,
      GameEventType.MoraleShifted,
      input.turn,
      input.phase,
    ),
    payload,
  };
}

/**
 * Emitted when a unit
 * is flagged to withdraw. `declaredBy: 'player'` is a human-declared
 * withdrawal; `declaredBy: 'forced'` is the Forced Withdrawal rule.
 * The reducer latches `isWithdrawing` and stores `retreatTargetEdge`.
 */
export function createWithdrawalDeclaredEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
  declaredBy: 'player' | 'forced',
): IGameEvent {
  const payload: IWithdrawalDeclaredPayload = {
    unitId,
    edge,
    declaredBy,
    turn,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.WithdrawalDeclared,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

export function createForcedWithdrawalTriggeredEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  reason: 'morale-broken' | 'crippled',
): IGameEvent {
  const payload: IForcedWithdrawalTriggeredPayload = {
    unitId,
    reason,
    turn,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.ForcedWithdrawalTriggered,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}
