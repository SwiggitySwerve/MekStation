/**
 * An aircraft in a battle that flies: what it may be ordered, what a flight
 * leaves behind, and its way off the map and back. MegaMek 48fcb2f64.
 */
import type {
  Facing,
  IBombLoad,
  IHexCoordinate,
  IHexGrid,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';

import type { FlightExit, IAerospaceCombatState } from './state';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import { isInBounds } from '../hexGrid';
import { hexNeighbor } from '../hexMath';
import { bombCount, loadBlockedReason, withBombs } from './bombs';
import {
  flyPath,
  roundsUntilReturn,
  type FlightKind,
  type FlightResult,
  type IFlight,
  type IFlyingAircraft,
  type IFlightOrders,
} from './flight';
import { fuelFor } from './fuel';
import { effectiveSafeThrust } from './state';

export interface IAircraftOrders extends IFlightOrders {
  /** Where an aircraft that was off the map comes back in. */
  readonly entry?: {
    readonly position: IHexCoordinate;
    readonly facing: Facing;
  };
  /** Fly over the edge for good. By default an aircraft comes back. */
  readonly leaveForGood?: true;
  /** The bombs to load it with, and its bomb bay; its first flight only. */
  readonly bombs?: IBombLoad;
  readonly bayBombs?: IBombLoad;
}

type Aircraft = Pick<
  IUnitGameState,
  'combatState' | 'destroyed' | 'pilotConscious' | 'shutdown'
>;

function aeroState(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): IAerospaceCombatState | undefined {
  return unit?.combatState?.kind === 'aero'
    ? unit.combatState.state
    : undefined;
}

/** The unit is an aircraft in the air, which moves by flight orders only. */
export function isInFlight(
  unit: Pick<IUnitGameState, 'combatState' | 'destroyed'> | undefined,
): boolean {
  return (
    !!unit && !unit.destroyed && isRepresentedAerospaceAirborne(unit) === true
  );
}

/** The aircraft flew off and is not over the map. */
export function isOffMap(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): boolean {
  return aeroState(unit)?.offMap === true;
}

/**
 * An aircraft off the map does nothing until its move brings it back, and one
 * that is out of control, shut down or without a waking pilot cannot be
 * steered (IAero.isOutControlTotal, Aero.java:588-590).
 */
export function aircraftSitsOut(
  unit: Pick<IUnitGameState, 'combatState' | 'destroyed'>,
  phase?: GamePhase,
): boolean {
  const state = aeroState(unit);
  if (!state) return false;
  if (state.offMap)
    return !(phase === GamePhase.Movement && state.returning === true);
  return (
    phase === GamePhase.Movement &&
    state.outOfControl === true &&
    isInFlight(unit)
  );
}

function flightKind(unit: IUnitGameState): FlightKind {
  if (aeroState(unit)?.spheroid) return 'spheroid';
  if (unit.unitType === UnitType.CONVENTIONAL_FIGHTER) return 'conventional';
  return unit.unitType === UnitType.SMALL_CRAFT ? 'smallCraft' : 'fighter';
}

/**
 * An aircraft may come back at `hex`: it is on the map and of the side it left
 * by, from which its last heading leads off the map
 * (TWGameManager.processLeaveMap).
 */
function isEntryHex(
  unit: Pick<IUnitGameState, 'facing'>,
  grid: IHexGrid,
  hex: IHexCoordinate,
): boolean {
  return (
    isInBounds(grid, hex) && !isInBounds(grid, hexNeighbor(hex, unit.facing))
  );
}

/** Every hex at which an aircraft may come back. */
export function entryHexes(
  unit: Pick<IUnitGameState, 'facing'>,
  grid: IHexGrid,
): readonly IHexCoordinate[] {
  return Array.from(grid.hexes.values(), ({ coord }) => coord).filter((coord) =>
    isEntryHex(unit, grid, coord),
  );
}

/** What `flyPath` needs to know of the unit as it starts this move. */
export function flyingAircraft(
  unit: IUnitGameState,
  entry?: IAircraftOrders['entry'],
): IFlyingAircraft | undefined {
  const state = aeroState(unit);
  if (!state) return undefined;
  const safeThrust = effectiveSafeThrust(state);
  return {
    position: entry?.position ?? unit.position,
    facing: entry?.facing ?? unit.facing,
    kind: flightKind(unit),
    velocity: state.currentVelocity,
    altitude: state.altitude,
    straightHexes: entry ? 0 : (state.flight?.straightHexes ?? 0),
    safeThrust,
    maxThrust: calculateMaxThrust(safeThrust),
  };
}

const refused = (reason: string): FlightResult => ({ ok: false, reason });

/** Fly the unit by `orders`, or say why it cannot. */
export function planFlight(
  parked: IUnitGameState,
  orders: IAircraftOrders,
  grid: IHexGrid,
): FlightResult {
  const { entry } = orders;
  const overload = loadBlockedReason(parked, orders);
  if (overload) return refused(overload);
  const unit = withBombs(parked, orders);
  const state = aeroState(unit);
  if (!state || !isInFlight(unit)) return refused('Only an aircraft flies');
  if (unit.shutdown) return refused('It is shut down');
  if (!unit.pilotConscious) return refused('The pilot is unconscious');
  if (state.outOfControl) return refused('It is out of control');
  if (state.offMap) {
    if (!state.returning)
      return refused(`It is back in turn ${state.offMapReturnTurn}`);
    if (!entry || !isEntryHex(unit, grid, entry.position))
      return refused('It comes back at the side it left by');
  } else if (entry) {
    return refused('It is over the map already');
  }
  const aircraft = flyingAircraft(unit, entry);
  if (!aircraft) return refused('Only an aircraft flies');
  const flown = flyPath(aircraft, orders, (hex) => isInBounds(grid, hex));
  const burnt = flown.ok ? fuelFor(unit, flown.flight.thrust) : undefined;
  if (!flown.ok || !burnt) return flown;
  return burnt.refusal
    ? refused(burnt.refusal)
    : { ok: true, flight: { ...flown.flight, fuel: burnt.fuel } };
}

/**
 * The orders of an aircraft that flies on as it does: present altitude, no
 * turn, and velocity 1 in place of a stall if it has the thrust.
 */
export function straightOnOrders(
  unit: IUnitGameState,
  grid: IHexGrid,
  entry?: IAircraftOrders['entry'],
): IAircraftOrders {
  const aircraft = flyingAircraft(unit);
  const spheroid = aircraft?.kind === 'spheroid';
  const orders: IAircraftOrders = {
    velocity: spheroid ? 0 : (aircraft?.velocity ?? 0),
    altitude: Math.max(1, aircraft?.altitude ?? 1),
    turns: [],
    ...(spheroid ? { hexes: 0 } : {}),
    ...(entry ? { entry } : {}),
  };
  if (orders.velocity !== 0 || spheroid) return orders;
  const moving = { ...orders, velocity: 1 };
  return planFlight(unit, moving, grid).ok ? moving : orders;
}

/** A flight as the move's event records it. */
export function flightRecord(
  flight: IFlight,
  { bombs, bayBombs, entry, leaveForGood }: IAircraftOrders,
): NonNullable<IMovementDeclaredPayload['flight']> {
  return {
    velocity: flight.velocity,
    altitude: flight.altitude,
    facings: flight.facings,
    straightHexes: flight.straightHexes,
    thrustInOneHex: flight.thrustInOneHex,
    ...(flight.overThrust ? { overThrust: true as const } : {}),
    ...(flight.fuel ? { fuel: flight.fuel } : {}),
    ...(flight.leftMap
      ? { exit: leaveForGood ? ('for-good' as const) : ('return' as const) }
      : {}),
    ...(entry ? { entered: true as const } : {}),
    ...(bombs && bombCount(bombs) > 0 ? { bombs } : {}),
    ...(bayBombs && bombCount(bayBombs) > 0 ? { bayBombs } : {}),
  };
}

/** The unit's combat state after the flight `payload` records. */
export function flownCombatState(
  payload: Pick<IMovementDeclaredPayload, 'flight' | 'path' | 'mpUsed'>,
  unit: Pick<IUnitGameState, 'combatState' | 'position'>,
): Pick<IUnitGameState, 'combatState'> {
  const state = aeroState(unit);
  const { flight } = payload;
  if (!state || !flight) return {};
  const { returning: _, ...held } = state;
  return {
    combatState: {
      kind: 'aero',
      state: {
        ...held,
        altitude: flight.altitude,
        currentVelocity: flight.velocity,
        nextVelocity: flight.velocity,
        fuelRemaining: Math.max(0, state.fuelRemaining - (flight.fuel ?? 0)),
        ...(flight.entered ? { offMap: false, offMapReturnTurn: -1 } : {}),
        ...(flight.bombs ? { bombs: flight.bombs } : {}),
        ...(flight.bayBombs ? { bayBombs: flight.bayBombs } : {}),
        flight: {
          path: payload.path ?? [unit.position],
          facings: flight.facings,
          straightHexes: flight.straightHexes,
          thrust: payload.mpUsed,
          thrustInOneHex: flight.thrustInOneHex,
          ...(flight.overThrust ? { overThrust: true as const } : {}),
          // A stall costs an altitude that is no part of the descent.
          descent: Math.max(
            0,
            state.altitude -
              flight.altitude -
              (flight.velocity === 0 && !state.spheroid ? 1 : 0),
          ),
          ...(flight.exit ? { exit: flight.exit } : {}),
        },
      },
    },
  };
}

/**
 * The aircraft at the start of `turn`. One that flew over the edge is gone now
 * (TWGameManager.handleFlyOffs, :6449-6497): in control again, its speed kept,
 * and back after `roundsUntilReturn`. Over the map the velocity halves,
 * rounded down (Aero.newRound, Aero.java:1157-1163). An aircraft that never
 * flew, as in battles recorded without flight, stays as it is.
 */
export function aircraftNewRound<T extends Aircraft>(unit: T, turn: number): T {
  const state = aeroState(unit);
  if (!state || unit.destroyed || (!state.flight && !state.offMap)) return unit;
  const withState = (next: IAerospaceCombatState): T => ({
    ...unit,
    combatState: { kind: 'aero' as const, state: next },
  });
  if (state.flight?.exit) {
    const { flight: _, outOfControl, ...held } = state;
    return withState({
      ...held,
      offMap: true,
      offMapReturnTurn:
        turn + roundsUntilReturn(state.currentVelocity, outOfControl === true),
    });
  }
  if (state.offMap)
    return state.returning || turn < state.offMapReturnTurn
      ? unit
      : withState({ ...state, returning: true });
  const velocity = Math.floor(state.nextVelocity / 2);
  return withState({
    ...state,
    currentVelocity: velocity,
    nextVelocity: velocity,
    flight: {
      path: [],
      facings: [],
      straightHexes: state.flight?.straightHexes ?? 0,
      thrust: 0,
      thrustInOneHex: 0,
      descent: 0,
    },
  });
}

/** How the aircraft will leave at the end of this turn, if it does. */
export function pendingExit(
  unit: Pick<IUnitGameState, 'combatState'>,
): FlightExit | undefined {
  return aeroState(unit)?.flight?.exit;
}
