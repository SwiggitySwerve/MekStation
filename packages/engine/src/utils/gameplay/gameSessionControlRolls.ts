/**
 * What happens to aircraft in the End phase: one that flew off for good is
 * gone, then the control rolls and the crashes they cause, then the bomb bays
 * that were under fire (TWPhasePreparationManager.java:252-258).
 */
import type {
  IHexGrid,
  IPSRResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { appendBombBayFires } from './aerospace/bombBay';
import { aerospaceControlChecks } from './aerospace/controlRoll';
import { appendAircraftCrash, hasComeDown } from './aerospace/flightCrash';
import { pendingExit } from './aerospace/flightState';
import { createPSRResolvedEvent, createUnitRetreatedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';

/** The side of the map each facing leads to. */
const EXIT_EDGES = ['north', 'east', 'east', 'south', 'west', 'west'] as const;

function leaves(unit: IUnitGameState): boolean {
  return (
    pendingExit(unit) === 'for-good' && !unit.destroyed && !unit.hasRetreated
  );
}

/**
 * Append the turn's End phase of every aircraft. The events carry no dice: the
 * capture around the command records them once.
 */
export function rollSessionControlRolls<Log extends ICombatLog>(
  session: Log,
  d6Roller: D6Roller,
  grid?: IHexGrid,
): Log {
  const { turn, units } = session.currentState;
  const turnEvents = session.events.filter((event) => event.turn === turn);
  // A finished game stays in its End phase; the turn is rolled once.
  const rolled = turnEvents.some(
    ({ type, payload }) =>
      type === GameEventType.PSRResolved &&
      (payload as IPSRResolvedPayload).reasonCode === PSRTrigger.OutOfControl,
  );
  if (rolled) return session;
  let current = session;
  for (const unit of Object.values(units)) {
    if (leaves(unit)) {
      current = appendEvent(
        current,
        createUnitRetreatedEvent(
          current.id,
          current.events.length,
          turn,
          GamePhase.End,
          unit.id,
          EXIT_EDGES[unit.facing],
        ),
      );
      continue;
    }
    for (const check of aerospaceControlChecks(unit, turnEvents, d6Roller)) {
      current = appendEvent(
        current,
        createPSRResolvedEvent({
          gameId: current.id,
          sequence: current.events.length,
          turn,
          phase: GamePhase.End,
          unitId: unit.id,
          ...check,
          reasonCode: PSRTrigger.OutOfControl,
        }),
      );
    }
    if (hasComeDown(current.currentState.units[unit.id]))
      current = appendAircraftCrash(current, unit.id, { d6Roller, grid });
  }
  return appendBombBayFires(current, turnEvents, d6Roller);
}
