import type { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IUnitGameState } from '@/types/gameplay/GameSessionStateTypes';
import type { UnitId } from '@/types/gameplay/TacticalShellInterfaces';

import {
  getActivePhaseUnitId,
  isActivationComplete,
  PHASE_LOCK_EVENTS,
} from '@/utils/gameplay/gameSessionActivation';

/** Only phases with a per-unit lock have an activation queue. */
export function hasPhaseQueue(phase: GamePhase): boolean {
  return PHASE_LOCK_EVENTS[phase] !== undefined;
}

/** Project the current actor without subscribing to a second session store. */
export function projectActiveUnitId(session: IGameSession): UnitId | null {
  return hasPhaseQueue(session.currentState.phase)
    ? getActivePhaseUnitId(session)
    : null;
}

/** The unit still owes its action and, when units take turns, it is its turn. */
export function mayActNow(
  session: IGameSession,
  unit: IUnitGameState,
): boolean {
  return (
    !isActivationComplete(unit) &&
    (!session.currentState.sequencedTurns ||
      projectActiveUnitId(session) === unit.id)
  );
}
