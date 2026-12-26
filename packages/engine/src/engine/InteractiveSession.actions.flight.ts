import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { MovementType } from '@/types/gameplay';
import {
  flyAircraft,
  flyStraightOn,
  hasFlown,
} from '@/utils/gameplay/aerospace/flightAction';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import {
  lockMovement,
  lockMovementUnlessMovingOn,
} from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';

import { appendInteractiveMovementInvalid } from './InteractiveSession.actions.movementPosture';

/**
 * End the move of an aircraft that has flown. Its thrust may have destroyed it
 * or knocked its pilot out, which puts it out of the order of the phase: the
 * lock still records that its turn is over.
 */
const lockFlown = (session: IGameSession, unitId: string): IGameSession =>
  lockMovementUnlessMovingOn(session, unitId, undefined);

/** Fly an aircraft and end its move, or record why the orders are refused. */
export function applyInteractiveSessionFlight(
  session: IGameSession,
  unitId: string,
  orders: IAircraftOrders,
  grid: IHexGrid,
  d6Roller: D6Roller,
): IGameSession {
  const unit = session.currentState.units[unitId];
  if (!unit || isActivationComplete(unit)) return session;
  const flown = flyAircraft(session, unitId, orders, grid, d6Roller);
  if (flown.ok) return lockFlown(flown.log, unitId);
  return appendInteractiveMovementInvalid({
    session,
    unitId,
    from: unit.position,
    to: unit.position,
    facing: unit.facing,
    movementType: MovementType.Walk,
    reason: 'NoLegalPath',
    details: flown.reason,
    mpCost: 0,
    heatGenerated: 0,
  });
}

/**
 * End a unit's move without orders. An aircraft cannot stand still: it flies
 * straight on.
 */
export function lockMovementOrFlyOn(
  session: IGameSession,
  unitId: string,
  grid: IHexGrid | undefined,
  d6Roller: D6Roller,
): IGameSession {
  const flown =
    grid && isInFlight(session.currentState.units[unitId])
      ? flyStraightOn(session, unitId, grid, d6Roller)
      : session;
  const unit = flown.currentState.units[unitId];
  return unit && hasFlown(unit)
    ? lockFlown(flown, unitId)
    : lockMovement(flown, unitId);
}
