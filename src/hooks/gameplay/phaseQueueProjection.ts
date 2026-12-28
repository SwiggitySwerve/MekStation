import type { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IUnitGameState } from '@/types/gameplay/GameSessionStateTypes';
import type { UnitId } from '@/types/gameplay/TacticalShellInterfaces';

import { activeSideFromSession } from '@/lib/multiplayer/turnOwnership';
import {
  GameStatus,
  type GameSide,
} from '@/types/gameplay/GameSessionCoreTypes';
import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
  isActivationComplete,
  PHASE_LOCK_EVENTS,
} from '@/utils/gameplay/gameSessionActivation';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';

/** Only phases with a per-unit lock have an activation queue. */
export function hasPhaseQueue(phase: GamePhase): boolean {
  return PHASE_LOCK_EVENTS[phase] !== undefined;
}

/** A hidden actor can still owe an activation. Initiative has no queue. */
export function hasPendingActivation(session: IGameSession): boolean {
  return hasPhaseQueue(session.currentState.phase) && !canAdvancePhase(session);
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

/** The player's units that still owe an order, while their side is up. */
export function openOrders(
  session: IGameSession,
  side: GameSide,
  commands: (unitId: string) => boolean,
): readonly string[] {
  const { status, phase, units } = session.currentState;
  if (
    status !== GameStatus.Active ||
    !hasPhaseQueue(phase) ||
    activeSideFromSession(session) !== side
  )
    return [];
  return getPhaseActivationOrder(session).filter((id) => {
    const unit = units[id];
    return unit?.side === side && !isActivationComplete(unit) && commands(id);
  });
}
