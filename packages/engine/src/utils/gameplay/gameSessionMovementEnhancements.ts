import {
  type IGameSession,
  type MovementEnhancementActivationKind,
} from '@/types/gameplay';

import { createMovementEnhancementActivatedEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { mayOrderMovementEnhancement } from './movement/movementBoosterState';

export function activateMovementEnhancement(
  session: IGameSession,
  unitId: string,
  enhancement: MovementEnhancementActivationKind,
): IGameSession {
  if (!mayOrderMovementEnhancement(session, unitId, enhancement)) {
    return session;
  }
  const { turn } = session.currentState;

  return appendEvent(
    session,
    createMovementEnhancementActivatedEvent(
      session.id,
      session.events.length,
      turn,
      unitId,
      enhancement,
    ),
  );
}
