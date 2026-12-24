/** Aircraft control rolls of the End phase (TWPhasePreparationManager.java:253). */
import type {
  IGameEvent,
  IGameSession,
  IGameState,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { aerospaceControlChecks } from './aerospace/controlRoll';
import { createPSRResolvedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';

/**
 * The turn's control roll events of every aircraft, to follow `events`. The
 * events carry no dice: the capture around the command records them once.
 */
export function controlRollEvents(
  state: Pick<IGameState, 'gameId' | 'turn' | 'units'>,
  events: readonly IGameEvent[],
  d6Roller: D6Roller,
): readonly IGameEvent[] {
  const turnEvents = events.filter(({ turn }) => turn === state.turn);
  // A finished game stays in its End phase; the turn is rolled once.
  const rolled = turnEvents.some(
    ({ type, payload }) =>
      type === GameEventType.PSRResolved &&
      (payload as IPSRResolvedPayload).reasonCode === PSRTrigger.OutOfControl,
  );
  if (rolled) return [];
  return Object.values(state.units)
    .flatMap((unit) =>
      aerospaceControlChecks(unit, turnEvents, d6Roller).map((check) => ({
        unitId: unit.id,
        check,
      })),
    )
    .map(({ unitId, check }, index) =>
      createPSRResolvedEvent({
        gameId: state.gameId,
        sequence: events.length + index,
        turn: state.turn,
        phase: GamePhase.End,
        unitId,
        ...check,
        reasonCode: PSRTrigger.OutOfControl,
      }),
    );
}

export function rollSessionControlRolls(
  session: IGameSession,
  d6Roller: D6Roller,
): IGameSession {
  return controlRollEvents(
    session.currentState,
    session.events,
    d6Roller,
  ).reduce(appendEvent, session);
}
