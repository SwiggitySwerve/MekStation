/**
 * The pure model of the flight orders panel and of the flight path on the map.
 * What may be flown, rolled for and struck is always asked of the engine
 * (`planFlight`, `strainChecks`, `aerospaceControlChecks`, `aircraftNewRound`,
 * `flightAttackBlockedReason`); nothing here repeats a flight rule.
 */
import type { IFlightDraft } from '@/stores/useGameplayStore';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import { mayActNow } from '@/hooks/gameplay/phaseQueueProjection';
import { buildEventActorLookup } from '@/lib/battle-session/gameplayTokens';
import {
  GamePhase,
  type Facing,
  type GameSide,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { withBombs } from '@/utils/gameplay/aerospace/bombs';
import { aerospaceControlChecks } from '@/utils/gameplay/aerospace/controlRoll';
import {
  HEXES_PER_VELOCITY,
  MAX_ALTITUDE,
  SPHEROID_HEXES,
  type IFlight,
} from '@/utils/gameplay/aerospace/flight';
import { flightAttackBlockedReason } from '@/utils/gameplay/aerospace/flightAttack';
import {
  aircraftNewRound,
  entryHexes,
  flightRecord,
  flownCombatState,
  flyingAircraft,
  planFlight,
  straightOnOrders,
} from '@/utils/gameplay/aerospace/flightState';
import { isInFlight, isOffMap } from '@/utils/gameplay/aerospace/flightStatus';
import { strainChecks } from '@/utils/gameplay/aerospace/flightStrain';
import { landingStrip } from '@/utils/gameplay/aerospace/landing';
import {
  isLandedAircraft,
  takeOffStrip,
} from '@/utils/gameplay/aerospace/takeOff';
import { isAirborneGameUnit } from '@/utils/gameplay/groundToGround';
import { isInBounds } from '@/utils/gameplay/hexGrid';
import { hexDistance, hexEquals, hexNeighbor } from '@/utils/gameplay/hexMath';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

import { FACING_ORDER } from '../FacingPicker.model';

/** The most velocity an order may carry over the wire (`FlyIntentSchema`). */
const VELOCITY_LIMIT = 100;

/**
 * The unit of `side` that waits for its move now: not moved yet and, when
 * units take turns, the one whose turn it is.
 */
export function unitToMove(
  session: IGameSession | null,
  unitId: string | null | undefined,
  side: GameSide,
): IUnitGameState | null {
  const state = session?.currentState;
  const unit = unitId ? state?.units[unitId] : undefined;
  if (!session || !unit || state?.phase !== GamePhase.Movement) return null;
  return unit.side === side && mayActNow(session, unit) ? unit : null;
}

/**
 * The aircraft of `side` that waits for its flight orders now: one in flight,
 * or one on the ground while `draft` holds its take-off.
 */
export function unitToFly(
  session: IGameSession | null,
  unitId: string | null | undefined,
  side: GameSide,
  draft: IFlightDraft | null,
): IUnitGameState | null {
  const unit = unitToMove(session, unitId, side);
  const takesOff =
    draft?.unitId === unitId &&
    draft?.orders.takeOff !== undefined &&
    isLandedAircraft(unit ?? undefined);
  return unit && (isInFlight(unit) || takesOff) ? unit : null;
}

export interface IEntryChoice {
  readonly position: IHexCoordinate;
  /** The facings that lead from `position` onto the map. */
  readonly facings: readonly Facing[];
}

/** Where an aircraft that is coming back may enter, and how it may face. */
export function entryChoices(
  unit: IUnitGameState,
  grid: IHexGrid,
): readonly IEntryChoice[] {
  return entryHexes(unit, grid)
    .map(({ q, r }) => ({
      position: { q, r },
      facings: FACING_ORDER.filter((facing) =>
        isInBounds(grid, hexNeighbor({ q, r }, facing)),
      ),
    }))
    .sort((a, b) => a.position.q - b.position.q || a.position.r - b.position.r);
}

/** The entry nearest to where it left, flying back the way it came. */
function defaultEntry(
  unit: IUnitGameState,
  grid: IHexGrid,
): IAircraftOrders['entry'] {
  const [nearest] = [...entryChoices(unit, grid)].sort(
    (a, b) =>
      hexDistance(unit.position, a.position) -
      hexDistance(unit.position, b.position),
  );
  if (!nearest) return undefined;
  const back = ((unit.facing + 3) % 6) as Facing;
  const facing = nearest.facings.includes(back) ? back : nearest.facings[0];
  return facing === undefined
    ? undefined
    : { position: nearest.position, facing };
}

/** The orders a new draft starts from: straight on. */
export function defaultOrders(
  unit: IUnitGameState,
  grid: IHexGrid,
): IAircraftOrders {
  return straightOnOrders(
    unit,
    grid,
    isOffMap(unit) ? defaultEntry(unit, grid) : undefined,
  );
}

/** Why the aircraft takes no orders at all, or null when it can be steered. */
export function steeringRefusal(
  unit: IUnitGameState,
  grid: IHexGrid,
): string | null {
  const straight = planFlight(unit, defaultOrders(unit, grid), grid);
  return straight.ok ? null : straight.reason;
}

/** The orders with altitude, velocity and drift held inside their scales. */
export function clampOrders(orders: IAircraftOrders): IAircraftOrders {
  const within = (value: number, low: number, high: number) =>
    Math.min(high, Math.max(low, value));
  return {
    ...orders,
    velocity: within(orders.velocity, 0, VELOCITY_LIMIT),
    altitude: within(orders.altitude, 1, MAX_ALTITUDE),
    ...(orders.hexes === undefined
      ? {}
      : { hexes: within(orders.hexes, 0, SPHEROID_HEXES) }),
  };
}

/** The velocities the engine accepts for a straight flight at this altitude. */
export function velocityLimits(
  unit: IUnitGameState,
  grid: IHexGrid,
  {
    bombs,
    bayBombs,
    entry,
  }: Pick<IAircraftOrders, 'bombs' | 'bayBombs' | 'entry'>,
): { readonly min: number; readonly max: number } {
  const straight = {
    ...defaultOrders(unit, grid),
    ...(entry ? { entry } : {}),
    ...(bombs ? { bombs } : {}),
    ...(bayBombs ? { bayBombs } : {}),
  };
  const accepts = (velocity: number) =>
    planFlight(unit, { ...straight, velocity }, grid).ok;
  let min = straight.velocity;
  let max = straight.velocity;
  while (min > 0 && accepts(min - 1)) min--;
  while (max < VELOCITY_LIMIT && accepts(max + 1)) max++;
  return { min, max };
}

/**
 * The hex counts after which one more turn, after those already ordered, is
 * accepted. Left and right are accepted alike, so one direction is asked.
 */
export function turnHexes(
  unit: IUnitGameState,
  grid: IHexGrid,
  orders: IAircraftOrders,
): readonly number[] {
  const longest = orders.hexes ?? orders.velocity * HEXES_PER_VELOCITY;
  const legal: number[] = [];
  for (
    let afterHexes = orders.turns.at(-1)?.afterHexes ?? 0;
    afterHexes <= longest;
    afterHexes++
  ) {
    const turns = [...orders.turns, { afterHexes, direction: 'left' as const }];
    if (planFlight(unit, { ...orders, turns }, grid).ok) legal.push(afterHexes);
  }
  return legal;
}

/** The unit as it would stand at the end of `flight`. */
function afterFlight(
  unit: IUnitGameState,
  flight: IFlight,
  orders: IAircraftOrders,
): IUnitGameState {
  return {
    ...unit,
    position: flight.path.at(-1) ?? unit.position,
    facing: flight.facings.at(-1) ?? unit.facing,
    ...flownCombatState(
      {
        path: flight.path,
        mpUsed: flight.thrust,
        flight: flightRecord(flight, orders),
      },
      unit,
    ),
  };
}

/** The turn in which an aircraft that left is over the map again. */
function returnTurn(flown: IUnitGameState, turn: number): number | null {
  const away = aircraftNewRound(flown, turn + 1).combatState;
  return away?.kind === 'aero' && away.state.offMap
    ? away.state.offMapReturnTurn
    : null;
}

export interface IFlightSummary {
  readonly thrust: number;
  readonly safeThrust: number;
  readonly maxThrust: number;
  readonly altitude: number;
  /** Fuel this flight burns and what is in the tank; null where it is free. */
  readonly fuel: { readonly burnt: number; readonly held: number } | null;
  /** What the End phase will roll for because of this flight. */
  readonly controlRolls: readonly string[];
  /** What is rolled for during the flight, for the thrust in one hex. */
  readonly strainRolls: readonly string[];
  readonly leftMap: boolean;
  /** Null when it stays over the map or does not come back. */
  readonly returnTurn: number | null;
  /** Enemies the path flies over that it may strike. */
  readonly strikes: readonly string[];
  /** Enemies the path flies over that it may not strike, and why. */
  readonly passed: {
    readonly names: readonly string[];
    readonly reason: string;
  } | null;
}

export type FlightPlan =
  | {
      readonly ok: true;
      /** The orders as they are sent. */
      readonly orders: IAircraftOrders;
      readonly summary: IFlightSummary;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * What flying `orders` would do, or why the engine refuses them. "Leave for
 * good" is dropped from a flight that stays over the map. Enemies the viewer
 * does not see are never named.
 */
export function flightPlan(
  session: IGameSession,
  grid: IHexGrid,
  unit: IUnitGameState,
  drafted: IAircraftOrders,
): FlightPlan {
  const planned = planFlight(unit, drafted, grid);
  if (!planned.ok) return planned;
  const { flight } = planned;
  const { leaveForGood, ...staying } = drafted;
  const orders: IAircraftOrders =
    flight.leftMap && leaveForGood ? drafted : staying;
  const flown = afterFlight(unit, flight, orders);

  const viewer = buildViewerVisibility(session, grid, unit.side);
  const names = buildEventActorLookup(session.units);
  const flownOver = Object.values(session.currentState.units).filter(
    (enemy) =>
      enemy.side !== unit.side &&
      !enemy.destroyed &&
      !enemy.hasRetreated &&
      !isAirborneGameUnit(enemy) &&
      !isUnitHiddenFromViewer(viewer, enemy.id) &&
      flight.path.some((hex) => hexEquals(hex, enemy.position)),
  );
  const refusals = flownOver.map((enemy) => ({
    name: names[enemy.id] ?? enemy.id,
    reason: flightAttackBlockedReason(flown, enemy),
  }));
  const refused = refusals.filter(({ reason }) => reason !== undefined);
  const aircraft = flyingAircraft(withBombs(unit, orders));

  return {
    ok: true,
    orders,
    summary: {
      thrust: flight.thrust,
      safeThrust: aircraft?.safeThrust ?? 0,
      maxThrust: aircraft?.maxThrust ?? 0,
      altitude: flight.altitude,
      fuel:
        flight.fuel === undefined || unit.combatState?.kind !== 'aero'
          ? null
          : {
              burnt: flight.fuel,
              held: unit.combatState.state.fuelRemaining,
            },
      // Heat is settled before the End phase, so only the flight's own causes
      // are asked for. The dice do not matter: only the reasons are read.
      controlRolls: aerospaceControlChecks(
        { ...flown, heat: 0 },
        [],
        () => 6,
      ).map(({ reason }) => reason),
      strainRolls: strainChecks(
        flown,
        flight.thrustByHex,
        unit.combatState?.kind === 'aero'
          ? unit.combatState.state.currentVelocity
          : 0,
      ).map(({ reason }) => reason),
      leftMap: flight.leftMap,
      returnTurn:
        flight.leftMap && !orders.leaveForGood
          ? returnTurn(flown, session.currentState.turn)
          : null,
      strikes: refusals
        .filter(({ reason }) => reason === undefined)
        .map(({ name }) => name),
      passed: refused[0]?.reason
        ? {
            names: refused.map(({ name }) => name),
            reason: refused[0].reason,
          }
        : null,
    },
  };
}

/**
 * The hexes on the map the drafted flight crosses, none while it is refused, or
 * those a landing or take-off needs, even when something is in the way.
 */
export function draftedPath(
  unit: IUnitGameState,
  grid: IHexGrid,
  draft: IAircraftOrders | null,
): readonly IHexCoordinate[] {
  if (draft?.landing || draft?.takeOff) {
    const strip = draft.landing
      ? landingStrip(unit, draft.landing)
      : takeOffStrip(unit, draft.takeOff ?? 'vertical');
    return [unit.position, ...strip].filter((hex) => isInBounds(grid, hex));
  }
  const planned = planFlight(unit, draft ?? defaultOrders(unit, grid), grid);
  return planned.ok ? planned.flight.path : [];
}
