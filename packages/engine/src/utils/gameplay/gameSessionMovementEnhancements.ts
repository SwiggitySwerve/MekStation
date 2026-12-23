import {
  GamePhase,
  GameStatus,
  LockState,
  type IGameSession,
  type MovementEnhancementActivationKind,
} from '@/types/gameplay';

import { createMovementEnhancementActivatedEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import {
  hasWorkingMASC,
  hasWorkingSupercharger,
} from './movement/movementBoosterState';

/** Whether the unit may arm this booster now. */
export function mayOrderMovementEnhancement(
  session: IGameSession,
  unitId: string | null | undefined,
  enhancement: MovementEnhancementActivationKind,
): boolean {
  const { phase, status, units } = session.currentState;
  const unit = unitId ? units[unitId] : undefined;
  if (
    status !== GameStatus.Active ||
    phase !== GamePhase.Movement ||
    !unit ||
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.lockState === LockState.Locked
  ) {
    return false;
  }

  return enhancement === 'MASC'
    ? hasWorkingMASC(unit) && !unit.activeMASC
    : hasWorkingSupercharger(unit) && !unit.activeSupercharger;
}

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
