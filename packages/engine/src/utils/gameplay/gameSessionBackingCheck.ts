/**
 * The roll for a backward step to another level. A 'Mech rolls and falls as on
 * any piloting check. A vehicle rolls to drive and on a failure stays in the
 * hex it came from, with no fall or damage (MegaMek 48fcb2f64
 * MovePathHandler.java:4653-4665). Java's `curPos = lastPos` sits behind a
 * `< 0` test that its roll never returns, so it never runs there; this does
 * what that line says.
 */
import type {
  IGameSession,
  IMovementInterruptedPayload,
} from '@/types/gameplay';

import type { MidMoveCheckHandler } from './gameSessionMidMoveChecks';
import type { walkedTo } from './gameSessionMoveStop';

import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { appendEvent } from './gameSessionEvents';
import { appendRoll } from './gameSessionVehicleSlide';
import {
  appendDisplacedAftermath,
  appendLandingLosses,
  planLanding,
} from './movementLanding';

/** `fall` for a unit that is not a vehicle; `walked` reads the move so far. */
export function stayingBack(
  fall: MidMoveCheckHandler,
  walked: typeof walkedTo,
): MidMoveCheckHandler {
  return (session: IGameSession, check) => {
    const { psr, step, move } = check;
    const { unitId } = move.declared;
    const { grid, d6Roller } = move;
    const unit = session.currentState.units[unitId];
    if (unit?.combatState?.kind !== 'vehicle') return fall(session, check);
    if (unit.destroyed || !step.from || !step.to) return { session };
    const rolled = appendRoll(
      session,
      unitId,
      psr,
      move.checkRoller ?? d6Roller,
    );
    if (rolled.passed) return { session: rolled.session };

    const soFar = walked(move, { ...step, index: step.index - 1 });
    // A friend it drove through may now be one unit too many for the hex.
    const landing = planLanding(rolled.session, {
      unitId,
      from: step.to,
      at: step.from,
      height: 0,
      grid,
      d6Roller,
    });
    const { at, displaced } = landing;
    const ended: IMovementInterruptedPayload = {
      unitId,
      cause: 'backing',
      at,
      facing: soFar.facing,
      hexesMoved: soFar.hexesMoved,
      mpSpent: soFar.mpSpent,
      ...soFar.counted,
      path: soFar.path,
      ...(displaced.length > 0 ? { displaced } : {}),
    };
    const stopped = appendEvent(
      rolled.session,
      createMovementInterruptedEvent({
        gameId: session.id,
        sequence: rolled.session.events.length,
        turn: session.currentState.turn,
        payload: ended,
      }),
    );
    return {
      session: appendDisplacedAftermath(appendLandingLosses(stopped, landing), {
        moverId: unitId,
        displaced,
        grid,
        d6Roller,
      }),
      ended,
    };
  };
}
