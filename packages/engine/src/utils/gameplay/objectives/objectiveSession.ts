/** The End Phase of a battle's objective points, on its event log. */
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { appendEvent } from '@/utils/gameplay/gameSession';

import { runObjectiveControlPass } from './objectiveEvents';

/** Records who holds each point now and what that pays. */
export function runSessionObjectivePass<Log extends ICombatLog>(
  session: Log,
): Log {
  const { currentState } = session;
  return runObjectiveControlPass(
    session.id,
    currentState,
    session.events.length,
    currentState.turn,
    currentState.phase,
  ).events.reduce((log, event) => appendEvent(log, event), session);
}
