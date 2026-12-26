import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import { unitsWithFlightsTold } from '@/lib/battle-session/fogView/flightsTold';

import { fireChoice, unitsPassing } from './aerospace/flightAttack';
import { appendThroughView, viewSession } from './gameSessionEvents';
import { isAirborneGameUnit } from './groundToGround';

/** The units as this shooter's fire finds them. */
function unitsForFireOf(
  session: IGameSession,
  shooter: IUnitGameState | undefined,
): IGameSession['currentState']['units'] {
  return shooter && !isAirborneGameUnit(shooter)
    ? unitsWithFlightsTold(session, shooter.side)
    : session.currentState.units;
}

/**
 * Let `act` declare or resolve an attack with an aircraft in flight shown
 * where the two units pass, as far as the attacker's side saw it fly.
 */
export function sessionThroughFlight(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  act: (shown: IGameSession) => IGameSession,
): IGameSession {
  const { currentState } = session;
  const { [attackerId]: attacker, [targetId]: target } = currentState.units;
  const known =
    target && isAirborneGameUnit(target)
      ? unitsForFireOf(session, attacker)
      : currentState.units;
  const units = unitsPassing(known, attackerId, targetId);
  return units === currentState.units
    ? act(session)
    : appendThroughView(session, { ...currentState, units }, act);
}

/**
 * The session as a unit sees it to choose its fire, and whom it may choose of
 * the units `inSight`, which is judged before any is shown where it passes.
 */
export function sessionFireChoice(
  session: IGameSession,
  shooterId: string,
  inSight?: (id: string) => boolean,
): {
  readonly session: IGameSession;
  readonly mayTarget: (id: string) => boolean;
} {
  const { currentState } = session;
  const units = unitsForFireOf(session, currentState.units[shooterId]);
  const { state, mayTarget } = fireChoice(
    units === currentState.units ? currentState : { ...currentState, units },
    shooterId,
    inSight,
  );
  return {
    session: state === currentState ? session : viewSession(session, state),
    mayTarget,
  };
}
