/**
 * One turn of flight over a ground map, from orders to path.
 *
 * The screen, the server, the computer player and the simulator all ask
 * `flyPath`, so an order that is offered is an order that is accepted. Rules
 * are those of MegaMek 48fcb2f64; file names below are its own.
 */
import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { hexNeighbor } from '../hexMath';

/** Hexes flown for each point of velocity (MoveStep.java:586). */
export const HEXES_PER_VELOCITY = 16;
/** Hexes flown straight before a turn may be bought (MoveStep.java:4687). */
const HEXES_BEFORE_THRUST_TURN = 8;
/** Thrust for one altitude up; down is free (UpStep.java, DownStep.java). */
const THRUST_PER_ALTITUDE = 2;
/** The highest altitude (AllowedDeploymentHelper.java:204). */
export const MAX_ALTITUDE = 10;

/** Most hexes a spheroid drifts in a turn (MoveStep.java:1908-1912). */
export const SPHEROID_HEXES = 8;

export type FlightKind = 'fighter' | 'conventional' | 'smallCraft' | 'spheroid';

export interface IFlightTurn {
  /** Hexes flown this turn before the aircraft turns. */
  readonly afterHexes: number;
  readonly direction: 'left' | 'right';
}

export interface IFlightOrders {
  /** The velocity flown this turn. */
  readonly velocity: number;
  /** The altitude at the end of the turn. */
  readonly altitude: number;
  readonly turns: readonly IFlightTurn[];
  /** Hexes a spheroid drifts; every other aircraft flies its velocity. */
  readonly hexes?: number;
}

export interface IFlyingAircraft {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly kind: FlightKind;
  readonly velocity: number;
  readonly altitude: number;
  /** Hexes flown straight since the last turn, over earlier rounds as well. */
  readonly straightHexes: number;
  readonly safeThrust: number;
  readonly maxThrust: number;
}

export interface IFlight {
  /** Every hex flown over, the start first. */
  readonly path: readonly IHexCoordinate[];
  /** The facing with which each hex of `path` was left. */
  readonly facings: readonly Facing[];
  readonly velocity: number;
  readonly altitude: number;
  readonly straightHexes: number;
  readonly thrust: number;
  /** The most thrust spent without entering a new hex. */
  readonly thrustInOneHex: number;
  /** The thrust spent before each new hex and after the last, without zeros. */
  readonly thrustByHex: readonly number[];
  readonly overThrust: boolean;
  /** Fuel burnt, in a battle where fuel counts. */
  readonly fuel?: number;
  /** The aircraft flew over the edge after the last hex of `path`. */
  readonly leftMap: boolean;
}

export type FlightResult =
  | { readonly ok: true; readonly flight: IFlight }
  | { readonly ok: false; readonly reason: string };

/** Straight hexes that earn a free turn (MoveStep.java:4757-4766). */
export function freeTurnAfter(kind: FlightKind, velocity: number): number {
  return 8 + (velocity - 1) * (kind === 'smallCraft' ? 6 : 4);
}

/** Thrust for a turn that is not free (MoveStep.java:4555-4562). */
export function thrustTurnCost(velocity: number): number {
  return Math.ceil(velocity / 2);
}

export type TurnOffer =
  | { readonly allowed: true; readonly thrust: number }
  | { readonly allowed: false; readonly reason: string };

/**
 * Whether an aircraft may turn now, and for how much (MoveStep.canAeroTurn,
 * :4668-4706). `turnsSinceEight` counts the turns since it last flew eight
 * straight hexes.
 */
export function turnOffer(input: {
  readonly kind: FlightKind;
  readonly velocity: number;
  readonly straightHexes: number;
  readonly hexesFlown: number;
  readonly turnsSinceEight: number;
}): TurnOffer {
  const { kind, velocity } = input;
  // MoveStep.java:4676: a spheroid spins as it likes.
  if (kind === 'spheroid') return { allowed: true, thrust: 0 };
  const free = freeTurnAfter(kind, velocity);
  if (input.straightHexes >= free) return { allowed: true, thrust: 0 };
  if (kind === 'conventional') {
    return {
      allowed: false,
      reason: `A conventional fighter turns only after ${free} straight hexes`,
    };
  }
  if (
    input.hexesFlown < HEXES_BEFORE_THRUST_TURN ||
    input.turnsSinceEight > 0
  ) {
    return {
      allowed: false,
      reason: `It must fly ${HEXES_BEFORE_THRUST_TURN} hexes before this turn`,
    };
  }
  return { allowed: true, thrust: thrustTurnCost(velocity) };
}

function turned(facing: Facing, direction: IFlightTurn['direction']): Facing {
  return ((facing + (direction === 'right' ? 1 : 5)) % 6) as Facing;
}

const refused = (reason: string): FlightResult => ({ ok: false, reason });

/**
 * Fly one turn: change speed, fly every hex of the velocity with the ordered
 * turns, then change altitude. An aircraft that crosses the edge has flown its
 * turn (MoveStep.java:1984-1998, MovePath `RETURN`).
 */
export function flyPath(
  aircraft: IFlyingAircraft,
  orders: IFlightOrders,
  onBoard: (hex: IHexCoordinate) => boolean,
): FlightResult {
  const { kind, maxThrust, safeThrust } = aircraft;
  const { velocity, altitude } = orders;
  if (!Number.isInteger(velocity) || velocity < 0)
    return refused('The velocity must be 0 or more');
  if (!Number.isInteger(altitude) || altitude < 1 || altitude > MAX_ALTITUDE)
    return refused(`The altitude must be 1 to ${MAX_ALTITUDE}`);

  const hexes =
    kind === 'spheroid' ? (orders.hexes ?? 0) : velocity * HEXES_PER_VELOCITY;
  if (kind === 'spheroid' && velocity !== 0)
    return refused('A spheroid hovers and has no velocity');
  if (kind === 'spheroid' && !(hexes >= 0 && hexes <= SPHEROID_HEXES))
    return refused(`A spheroid drifts at most ${SPHEROID_HEXES} hexes`);

  let thrust = Math.abs(velocity - aircraft.velocity);
  let sinceHex = thrust;
  const thrustByHex: number[] = [];
  let { facing, straightHexes } = aircraft;
  let turnsSinceEight = 0;
  let leftMap = false;
  const path: IHexCoordinate[] = [aircraft.position];
  const facings: Facing[] = [];
  const turns = [...orders.turns];
  // One thrust carries a spheroid eight hexes (MoveStep.java:754-758).
  if (kind === 'spheroid' && hexes > 0) thrust = sinceHex = 1;

  for (let flown = 0; flown <= hexes; flown++) {
    while (turns[0]?.afterHexes === flown) {
      const [turn] = turns.splice(0, 1);
      const offer = turnOffer({
        kind,
        velocity,
        straightHexes,
        hexesFlown: flown,
        turnsSinceEight,
      });
      if (!turn || !offer.allowed)
        return refused(offer.allowed ? 'No turn ordered' : offer.reason);
      facing = turned(facing, turn.direction);
      thrust += offer.thrust;
      sinceHex += offer.thrust;
      straightHexes = 0;
      turnsSinceEight++;
    }
    facings.push(facing);
    if (flown === hexes) break;
    const next = hexNeighbor(path[path.length - 1]!, facing);
    if (!onBoard(next)) {
      leftMap = true;
      break;
    }
    path.push(next);
    if (sinceHex > 0) thrustByHex.push(sinceHex);
    sinceHex = 0;
    straightHexes++;
    // Eight straight hexes allow the next turn (MoveStep.java:597-601).
    if (straightHexes >= HEXES_BEFORE_THRUST_TURN) turnsSinceEight = 0;
  }
  if (turns.length > 0) return refused('A turn lies beyond the flight path');

  const climb = Math.max(0, altitude - aircraft.altitude) * THRUST_PER_ALTITUDE;
  thrust += climb;
  if (sinceHex + climb > 0) thrustByHex.push(sinceHex + climb);
  // A spheroid sinks without thrust or a descent, any other aircraft when it
  // stalls over the map (MovePathHandler.java:1396-1430).
  const sinks =
    kind === 'spheroid'
      ? thrust === 0 && altitude === aircraft.altitude
      : velocity === 0;
  if (thrust > maxThrust)
    return refused(`It needs ${thrust} thrust and has ${maxThrust}`);

  return {
    ok: true,
    flight: {
      path,
      facings,
      velocity,
      altitude: sinks ? altitude - 1 : altitude,
      straightHexes,
      thrust,
      thrustInOneHex: Math.max(0, ...thrustByHex),
      thrustByHex,
      overThrust: thrust > safeThrust,
      leftMap,
    },
  };
}

/** Rounds until an aircraft that left is back (Compute.java:7236-7244). */
export function roundsUntilReturn(
  velocity: number,
  outOfControl: boolean,
): number {
  return 1 + Math.ceil(velocity / 4) + (outOfControl ? 2 : 0);
}
