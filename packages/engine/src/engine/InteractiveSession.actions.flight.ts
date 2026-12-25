import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { MovementType } from '@/types/gameplay';
import {
  flyAircraft,
  flyStraightOn,
} from '@/utils/gameplay/aerospace/flightAction';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { lockMovement } from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';

import { appendInteractiveMovementInvalid } from './InteractiveSession.actions.movementPosture';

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
  if (flown.ok) return lockMovement(flown.log, unitId);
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
  return lockMovement(flown, unitId);
}
