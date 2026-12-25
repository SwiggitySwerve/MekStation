/**
 * The move of an aircraft in the air, for a player, the computer and the
 * simulator alike. Its rolls come in the End phase (gameSessionControlRolls).
 */
import type { IBombLoad, IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { MovementType } from '@/types/gameplay';

import type { IFlight } from './flight';

import { createMovementDeclaredEvent } from '../gameEvents/movementDeclared';
import { appendEvent } from '../gameSessionEvents';
import { chooseFlight } from './flightPilot';
import {
  flightRecord,
  planFlight,
  straightOnOrders,
  type IAircraftOrders,
} from './flightState';
import { aircraftSitsOut, isInFlight, isOffMap } from './flightStatus';

export type FlownLog<Log> =
  | { readonly ok: true; readonly log: Log }
  | { readonly ok: false; readonly reason: string };

/** The recorded move of a planned flight. */
function appendFlight<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  flight: IFlight,
  orders: IAircraftOrders,
): Log {
  const { path, facings } = flight;
  const [from] = path;
  const to = path.at(-1);
  const facing = facings.at(-1);
  if (!from || !to || facing === undefined) return log;
  return appendEvent(
    log,
    createMovementDeclaredEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn: log.currentState.turn,
      unitId,
      from,
      to,
      facing,
      movementType: flight.overThrust ? MovementType.Run : MovementType.Walk,
      mpUsed: flight.thrust,
      heatGenerated: 0,
      path,
      options: {
        hexesMoved: path.length - 1,
        flight: flightRecord(flight, orders),
      },
    }),
  );
}

/** Fly `unitId` by `orders`, or say why it cannot. */
export function flyAircraft<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  orders: IAircraftOrders,
  grid: IHexGrid,
): FlownLog<Log> {
  const unit = log.currentState.units[unitId];
  if (!unit) return { ok: false, reason: 'Unknown unit' };
  if (hasFlown(unit)) return { ok: false, reason: 'It has flown this turn' };
  const planned = planFlight(unit, orders, grid);
  return planned.ok
    ? { ok: true, log: appendFlight(log, unitId, planned.flight, orders) }
    : planned;
}

/** Whether the aircraft made its move this turn. */
export function hasFlown(
  unit: ICombatLog['currentState']['units'][string],
): boolean {
  return (
    unit.combatState?.kind === 'aero' &&
    (unit.combatState.state.flight?.path.length ?? 0) > 0
  );
}

/**
 * An aircraft whose pilot gives no order flies straight on: it cannot stand
 * still. One that cannot be steered, or waits off the map, stays as it is.
 */
export function flyStraightOn<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  grid: IHexGrid,
): Log {
  const unit = log.currentState.units[unitId];
  if (!unit || !isInFlight(unit) || isOffMap(unit) || hasFlown(unit))
    return log;
  if (aircraftSitsOut(unit, log.currentState.phase)) return log;
  const flown = flyAircraft(log, unitId, straightOnOrders(unit, grid), grid);
  return flown.ok ? flown.log : log;
}

/** The computer's move of an aircraft in flight. */
export function flyByComputer<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  enemies: readonly IUnitGameState[],
  grid: IHexGrid,
  /** What it takes aboard before its first flight. */
  bombs?: IBombLoad,
): Log {
  const unit = log.currentState.units[unitId];
  if (!unit || aircraftSitsOut(unit, log.currentState.phase)) return log;
  const orders = chooseFlight(unit, enemies, grid, bombs);
  const flown = orders && flyAircraft(log, unitId, orders, grid);
  return flown?.ok ? flown.log : flyStraightOn(log, unitId, grid);
}
