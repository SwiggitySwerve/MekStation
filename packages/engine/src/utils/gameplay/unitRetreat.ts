/** A unit leaves the map alive, and takes whoever rides in it or clings to it. */
import type { GamePhase } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { createUnitRetreatedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { passengersOf } from './transport/passengers';

/**
 * Records that each unit aboard `unitId` is gone over `edge`, then a squad
 * swarming it, then the unit itself: a viewer who sees it leave sees them until
 * then (MegaMek 48fcb2f64, TWGameManager.java:6365-6386; for a skid
 * :4761-4775). MegaMek counts the squad of a fleeing unit as captured
 * (:6411-6430); here it is recorded as any unit that left. A unit its side
 * gives up by conceding does not flee: a squad swarming it stays, and the
 * exit of its host frees it.
 */
export function appendUnitRetreat<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
  phase: GamePhase = session.currentState.phase,
  conceded = false,
): Log {
  const aboard = passengersOf(session.currentState, unitId);
  const swarmer = conceded
    ? undefined
    : session.currentState.units[unitId]?.swarmedByUnitId;
  const gone = [
    ...aboard.map(({ unit }) => unit.id),
    ...(swarmer ? [swarmer] : []),
    unitId,
  ];
  return gone.reduce(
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
