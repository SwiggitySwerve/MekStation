/**
 * How the computer flies an aircraft over a ground map, in a player's battle
 * and in the simulator alike. As MegaMek's AeroGroundPathFinder it stays slow
 * and within safe thrust, keeps to the height from which it can strike and
 * prefers a path over an enemy; a damaged one, or one low on fuel, leaves for good. It rolls no
 * dice, so the same battle flies the same way.
 */
import type {
  Facing,
  IBombLoad,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import type { IFlight, IFlightTurn } from './flight';

import { isAirborneGameUnit } from '../groundToGround';
import { isInBounds } from '../hexGrid';
import { hexDistance, hexEquals, hexNeighbor } from '../hexMath';
import { HEXES_PER_VELOCITY, SPHEROID_HEXES } from './flight';
import { STRIKE_ALTITUDE } from './flightAttack';
import {
  entryHexes,
  flyingAircraft,
  planFlight,
  type IAircraftOrders,
} from './flightState';
import { isOffMap } from './flightStatus';
import { fuelIsLow } from './fuel';

/** The computer flies no faster over a ground map (AeroGroundPathFinder:70). */
const FASTEST = 3;
/** Turns looked at in one flight. */
const MOST_TURNS = 3;
/** One that comes back has every edge hex to choose from, so it turns once. */
const ENTRY_TURNS = 1;
/** A strike costs an altitude, so it keeps this much below it. */
const LOWEST = 3;

type Turns = readonly IFlightTurn[];

/** Every way to turn on a flight of `hexes`, coarser the longer it is. */
function turnPlans(hexes: number, mostTurns: number): readonly Turns[] {
  const step = Math.max(1, Math.floor(hexes / 8));
  const plans: Turns[] = [[]];
  let last: readonly Turns[] = [[]];
  for (let count = 0; count < mostTurns; count++) {
    last = last.flatMap((turns) => {
      const from = turns.at(-1)?.afterHexes;
      const starts: number[] = [];
      for (let at = from === undefined ? 0 : from + 8; at < hexes; at += step)
        starts.push(at);
      // Later turns come as soon as they may: that keeps the search small.
      return (from === undefined ? starts : starts.slice(0, 2)).flatMap(
        (afterHexes) =>
          (['left', 'right'] as const).map((direction) => [
            ...turns,
            { afterHexes, direction },
          ]),
      );
    });
    plans.push(...last);
  }
  return plans;
}

/** Hexes ahead before the edge, up to one velocity. */
function roomAhead(from: IHexCoordinate, facing: Facing, grid: IHexGrid) {
  let hex = hexNeighbor(from, facing);
  let room = 0;
  while (room < HEXES_PER_VELOCITY && isInBounds(grid, hex)) {
    hex = hexNeighbor(hex, facing);
    room++;
  }
  return room;
}

interface IPilotView {
  readonly grid: IHexGrid;
  readonly ground: readonly IUnitGameState[];
  readonly leaving: boolean;
}

/** How good a flight is; the first of the best is flown. */
function worthOf(flight: IFlight, view: IPilotView): number {
  if (view.leaving) return (flight.leftMap ? 100 : 0) - flight.path.length;
  const { path, facings, altitude, leftMap, velocity } = flight;
  const over = view.ground.filter(({ position }) =>
    path.some((hex, index) => index > 0 && hexEquals(hex, position)),
  ).length;
  const strikes =
    over > 0 && altitude <= STRIKE_ALTITUDE && altitude >= 2 ? 40 : 0;
  const end = path.at(-1);
  const heading = facings.at(-1);
  const nearest =
    end && view.ground.length > 0
      ? Math.min(
          ...view.ground.map(({ position }) => hexDistance(end, position)),
        )
      : 0;
  const room =
    end && heading !== undefined ? roomAhead(end, heading, view.grid) : 0;
  return (
    strikes +
    Math.min(over, 3) +
    (leftMap ? -20 : room / 2) -
    (velocity === 0 ? 60 : 0) -
    4 * Math.abs(altitude - STRIKE_ALTITUDE) -
    (altitude < LOWEST ? 10 : 0) -
    nearest / 4 -
    flight.thrust / 8
  );
}

/** Where an aircraft that is due may come back in, heading inwards. */
function entriesFor(
  unit: IUnitGameState,
  grid: IHexGrid,
): readonly IAircraftOrders['entry'][] {
  if (!isOffMap(unit)) return [undefined];
  const facing = ((unit.facing + 3) % 6) as Facing;
  return entryHexes(unit, grid).map((position) => ({ position, facing }));
}

/** The orders the computer gives, or none when the aircraft cannot fly. */
export function chooseFlight(
  unit: IUnitGameState,
  enemies: readonly IUnitGameState[],
  grid: IHexGrid,
  /** What it takes aboard before its first flight. */
  bombs?: IBombLoad,
): IAircraftOrders | undefined {
  const aircraft = flyingAircraft(unit);
  if (!aircraft) return undefined;
  const leaving =
    unit.isRetreating === true ||
    unit.isWithdrawing === true ||
    fuelIsLow(unit);
  const view: IPilotView = {
    grid,
    leaving,
    ground: enemies.filter(
      (enemy) =>
        !enemy.destroyed && !enemy.hasRetreated && !isAirborneGameUnit(enemy),
    ),
  };
  const spheroid = aircraft.kind === 'spheroid';
  const speeds = spheroid
    ? [0]
    : Array.from({ length: FASTEST }, (_, index) => index + 1);
  const heights = [...new Set([-1, 0, 1].map((up) => aircraft.altitude + up))];
  let best: { orders: IAircraftOrders; worth: number } | undefined;
  for (const entry of entriesFor(unit, grid)) {
    for (const velocity of speeds) {
      const hexes = spheroid ? SPHEROID_HEXES : velocity * HEXES_PER_VELOCITY;
      for (const turns of turnPlans(hexes, entry ? ENTRY_TURNS : MOST_TURNS)) {
        for (const altitude of heights) {
          const orders: IAircraftOrders = {
            velocity,
            altitude,
            turns,
            ...(spheroid ? { hexes } : {}),
            ...(entry ? { entry } : {}),
            ...(bombs ? { bombs } : {}),
            ...(leaving ? { leaveForGood: true as const } : {}),
          };
          const planned = planFlight(unit, orders, grid);
          if (!planned.ok || planned.flight.overThrust) continue;
          const worth = worthOf(planned.flight, view);
          if (!best || worth > best.worth) best = { orders, worth };
        }
      }
    }
  }
  return best?.orders;
}
