/** A unit leaves the map alive, and takes whoever rides in it along. */
import type { GamePhase } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { createUnitRetreatedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { passengersOf } from './gameState/passengerState';

/**
 * Records that each unit aboard `unitId` is gone over `edge`, then the same of
 * the unit itself: a viewer who sees it leave sees them until then (MegaMek 48fcb2f64, TWGameManager.java:6365-6386; for a skid :4761-4764).
 */
export function appendUnitRetreat<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
  phase: GamePhase = session.currentState.phase,
): Log {
  const aboard = passengersOf(session.currentState, unitId);
  return [...aboard.map(({ unit }) => unit.id), unitId].reduce(
    (log, id) =>
      appendEvent(
        log,
        createUnitRetreatedEvent(
          log.id,
          log.events.length,
          log.currentState.turn,
          phase,
          id,
          edge,
        ),
      ),
    session,
  );
}
