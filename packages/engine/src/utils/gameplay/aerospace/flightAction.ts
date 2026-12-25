/**
 * The move of an aircraft in the air, for a player, the computer and the
 * simulator alike. Hard flying is rolled for at once (flightStrain), the rest
 * in the End phase (gameSessionControlRolls).
 */
import type { IBombLoad, IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { MovementType } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';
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
import { appendFlightStrain } from './flightStrain';
import { appendLanding } from './landing';
import { appendVerticalTakeOff, chooseTakeOff } from './takeOff';

export type FlownLog<Log> =
  | { readonly ok: true; readonly log: Log }
  | { readonly ok: false; readonly reason: string };

/** The recorded move of a planned flight, and what it did to the aircraft. */
function appendFlight<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  flight: IFlight,
  orders: IAircraftOrders,
  d6Roller: D6Roller,
): Log {
  const { path, facings } = flight;
  const [from] = path;
  const to = path.at(-1);
  const facing = facings.at(-1);
  const before = log.currentState.units[unitId]?.combatState;
  if (!from || !to || facing === undefined || before?.kind !== 'aero')
    return log;
  const flown = appendEvent(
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
  return appendFlightStrain(
    flown,
    unitId,
    flight.thrustByHex,
    before.state.currentVelocity,
    d6Roller,
  );
}

/** Fly `unitId` by `orders`, or say why it cannot. */
export function flyAircraft<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  orders: IAircraftOrders,
  grid: IHexGrid,
  d6Roller: D6Roller,
): FlownLog<Log> {
  const unit = log.currentState.units[unitId];
  if (!unit) return { ok: false, reason: 'Unknown unit' };
  if (hasFlown(unit)) return { ok: false, reason: 'It has flown this turn' };
  if (orders.takeOff)
    return appendVerticalTakeOff(log, unitId, orders, grid, d6Roller);
  if (orders.landing)
    return appendLanding(log, unitId, orders.landing, grid, d6Roller);
  const planned = planFlight(unit, orders, grid);
  return planned.ok
    ? {
        ok: true,
        log: appendFlight(log, unitId, planned.flight, orders, d6Roller),
      }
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
  d6Roller: D6Roller,
): Log {
  const unit = log.currentState.units[unitId];
  if (!unit || !isInFlight(unit) || isOffMap(unit) || hasFlown(unit))
    return log;
  if (aircraftSitsOut(unit, log.currentState.phase)) return log;
  const flown = flyAircraft(
    log,
    unitId,
    straightOnOrders(unit, grid),
    grid,
    d6Roller,
  );
  return flown.ok ? flown.log : log;
}

/** The computer's move of an aircraft in flight, or its take-off. */
export function flyByComputer<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  enemies: readonly IUnitGameState[],
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid: IHexGrid },
  /** What it takes aboard before its first flight. */
  bombs?: IBombLoad,
): Log {
  const unit = log.currentState.units[unitId];
  if (!unit || aircraftSitsOut(unit, log.currentState.phase)) return log;
  const orders = isInFlight(unit)
    ? chooseFlight(unit, enemies, grid, bombs)
    : chooseTakeOff(unit, grid, bombs);
  const flown = orders && flyAircraft(log, unitId, orders, grid, d6Roller);
  return flown?.ok ? flown.log : flyStraightOn(log, unitId, grid, d6Roller);
}
