import {
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IGmCorrectionAppliedPayload,
} from '@/types/gameplay';

import { createEventBase } from './base';

/** Builds the next event of this session for a GM correction. */
export function createGmCorrectionAppliedEvent(
  session: IGameSession,
  payload: IGmCorrectionAppliedPayload,
): IGameEvent {
  const { turn, phase } = session.currentState;
  return {
    ...createEventBase(
      session.id,
      (session.events.at(-1)?.sequence ?? -1) + 1,
      GameEventType.GmCorrectionApplied,
      turn,
      phase,
      'unitId' in payload ? payload.unitId : undefined,
    ),
    payload,
  };
}
