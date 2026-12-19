import type { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';
/** @spec openspec/specs/game-session-management/spec.md */
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { UnitId } from '@/types/gameplay/TacticalShellInterfaces';

import {
  getActivePhaseUnitId,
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
