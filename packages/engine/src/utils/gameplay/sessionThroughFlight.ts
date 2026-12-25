import type { IGameSession } from '@/types/gameplay';

import { fireChoice, unitsPassing } from './aerospace/flightAttack';
import { appendThroughView, viewSession } from './gameSessionEvents';

/**
 * Let `act` declare or resolve an attack with an aircraft in flight shown
 * where the two units pass.
 */
export function sessionThroughFlight(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  act: (shown: IGameSession) => IGameSession,
): IGameSession {
  const { currentState } = session;
  const units = unitsPassing(currentState.units, attackerId, targetId);
  return units === currentState.units
    ? act(session)
    : appendThroughView(session, { ...currentState, units }, act);
}

/** The session as a unit sees it to choose its fire, and whom it may choose. */
export function sessionFireChoice(
  session: IGameSession,
  shooterId: string,
): {
  readonly session: IGameSession;
  readonly mayTarget: (id: string) => boolean;
} {
  const { state, mayTarget } = fireChoice(session.currentState, shooterId);
  return {
    session:
      state === session.currentState ? session : viewSession(session, state),
    mayTarget,
  };
}
