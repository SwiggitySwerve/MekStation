import type {
  GameEventPayload,
  GameEventType,
  IGameEvent,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createBattleArmorEventBase as createUnitEventBase } from './battleArmorCommon';

export type IStatusCheckEventContext = IGameplayEventContext;

export function createStatusCheckEvent(
  eventType: GameEventType,
  context: IStatusCheckEventContext,
  payload: GameEventPayload,
): IGameEvent {
  return {
    ...createUnitEventBase(context, eventType),
    payload,
  };
}
