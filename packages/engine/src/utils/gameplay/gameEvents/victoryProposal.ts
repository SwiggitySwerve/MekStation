/** Builds the event of an open or withdrawn custom objective claim. */
import type { IGameEvent, IGameSession } from '@/types/gameplay';
import type { IVictoryProposalChangedPayload } from '@/types/gameplay/GameSessionObjectiveEvents';

import { type DuelSide, GameEventType } from '@/types/gameplay';

import { createEventBase } from './base';

export function createVictoryProposalEvent(
  session: IGameSession,
  by: DuelSide,
  winner: IVictoryProposalChangedPayload['winner'],
): IGameEvent {
  const { turn, phase } = session.currentState;
  const payload: IVictoryProposalChangedPayload = { by, winner };
  return {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.VictoryProposalChanged,
      turn,
      phase,
    ),
    payload,
  };
}
