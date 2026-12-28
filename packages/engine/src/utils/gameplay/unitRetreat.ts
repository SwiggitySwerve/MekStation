/** A unit leaves the map alive, and takes whoever rides in it or clings to it. */
import type { GamePhase } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { createUnitRetreatedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { passengersOf } from './transport/passengers';

/**
 * How a unit goes off the map: it flees (or flies off), a skid or sideslip
 * pushes it off, or its side gives it up by conceding.
 */
export type UnitExitManner = 'flees' | 'pushed_off' | 'concedes';

/**
 * Records that each unit aboard `unitId` is gone over `edge`, then a squad
 * swarming it, then the unit itself: a viewer who sees it leave sees them until
 * then (MegaMek 48fcb2f64, TWGameManager.java:6365-6386; pushed off
 * :4754-4775).
 *
 * The squad of a fleeing unit is captured by it (:6411-6432). The squad of one
 * pushed off leaves with it and is nobody's prisoner (REMOVE_PUSHED,
 * :4765-4773). A conceding side's unit does not flee: a squad swarming it
 * stays, and the exit of its host frees it.
 */
export function appendUnitRetreat<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
  phase: GamePhase = session.currentState.phase,
  manner: UnitExitManner = 'flees',
): Log {
  const aboard = passengersOf(session.currentState, unitId);
  const swarmer =
    manner === 'concedes'
      ? undefined
      : session.currentState.units[unitId]?.swarmedByUnitId;
  const captor = manner === 'flees' ? unitId : undefined;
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
          id === swarmer ? captor : undefined,
        ),
      ),
    session,
  );
}
