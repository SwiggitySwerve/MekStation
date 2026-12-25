/**
 * An aircraft that leaves the ground. Over a runway it needs room but no roll;
 * straight up it needs no runway, but a piloting roll. MegaMek 48fcb2f64
 * IAero.java:441-497, :720-841, TWGameManager.java:9029-9115,
 * MovePathHandler.java:958-1009.
 */
import type {
  IBombLoad,
  IHexCoordinate,
  IHexGrid,
  ITakeOffMove,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, MovementType, PSRTrigger } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { D6Roller } from '../diceTypes';
import type { IOrderLog } from '../orderLog';
import type { IAircraftOrders } from './flightState';
import type { IRunwayObstacle } from './runway';
import type { IAerospaceCombatState } from './state';

import { struckInGroupsEvents } from '../fallOnUnit';
import { createMovementDeclaredEvent } from '../gameEvents/movementDeclared';
import { appendEvent } from '../gameSessionEvents';
import { getHex } from '../hexGrid';
import { hexNeighbor } from '../hexMath';
import { splitPhysicalDamageIntoClusters } from '../physicalAttacks';
import { loadBlockedReason, withBombs } from './bombs';
import { controlRollTarget } from './controlRoll';
import { flightRecord } from './flightState';
import { aeroState, isInFlight } from './flightStatus';
import { appendPilotingRoll } from './pilotingRoll';
import {
  featuresAt,
  firstObstacle,
  hexesAhead,
  runwayRefusal,
  takeOffLength,
  unitsKnownTo,
} from './runway';
import { effectiveSafeThrust } from './state';

/** Thrust a vertical take-off calls for (IAero.java:771). */
const VERTICAL_THRUST = 2;
/** What the highest roll the computer dares needs, above even odds. */
const COMPUTER_DARES = 7;

export type TakeOffPlan =
  | {
      readonly ok: true;
      /** The number the piloting roll must reach. */
      readonly targetNumber: number;
      /** That of the second roll, which a miss by 3 or 4 is given. */
      readonly secondTarget: number;
    }
  | { readonly ok: false; readonly reason: string };

const refused = (reason: string): TakeOffPlan => ({ ok: false, reason });

/** Every hex around it lies higher (IAero.java:463-492). */
function inCrater({ position }: IUnitGameState, grid: IHexGrid): boolean {
  const level = getHex(grid, position)?.elevation ?? 0;
  return ([0, 1, 2, 3, 4, 5] as const).every((facing) => {
    const beside = getHex(grid, hexNeighbor(position, facing));
    return !beside || beside.elevation > level;
  });
}

/** What the ground and the damage add to the roll (IAero.java:441-497). */
function takeOffModifier(
  unit: IUnitGameState,
  state: IAerospaceCombatState,
  grid: IHexGrid,
): number {
  const ground = featuresAt(grid, unit.position).map(({ type }) => type);
  const paved =
    ground.includes(TerrainType.Pavement) &&
    !ground.includes(TerrainType.Rubble);
  return (
    (state.gearHit ? 1 : 0) +
    (state.thrusterHits ? 3 : 0) -
    (paved ? 1 : 0) +
    (unit.unitType === UnitType.SMALL_CRAFT ? 0 : 2) +
    (inCrater(unit, grid) ? 3 : 0)
  );
}

/** The orders of a take-off, which ends at altitude 1 and velocity 1. */
export const takeOffOrders = (
  takeOff: ITakeOffMove['kind'],
): IAircraftOrders => ({ velocity: 1, altitude: 1, turns: [], takeOff });

/** Whether the unit is an aircraft on the ground, which might take off. */
export function isLandedAircraft(
  unit: IUnitGameState | undefined,
): unit is IUnitGameState {
  return (
    aeroState(unit) !== undefined &&
    !unit?.destroyed &&
    !isInFlight(unit) &&
    unit?.unitType !== UnitType.DROPSHIP
  );
}

type Load = Pick<IAircraftOrders, 'bombs' | 'bayBombs'>;

/** The aircraft with its load aboard, or why it cannot leave the ground. */
function readyToTakeOff(
  parked: IUnitGameState,
  orders: Load,
):
  | { readonly unit: IUnitGameState; readonly state: IAerospaceCombatState }
  | string {
  const unit = withBombs(parked, orders);
  const state = aeroState(unit);
  if (!isLandedAircraft(parked) || !state)
    return 'Only an aircraft on the ground takes off';
  const overload = loadBlockedReason(parked, orders);
  if (overload) return overload;
  if (unit.shutdown) return 'It is shut down';
  if (!unit.pilotConscious) return 'The pilot is unconscious';
  if (state.spheroid) return 'A spheroid craft cannot take off yet';
  return { unit, state };
}

/** The hexes a take-off crosses, the last being where it is in the air. */
export function takeOffStrip(
  unit: IUnitGameState,
  kind: ITakeOffMove['kind'],
): readonly IHexCoordinate[] {
  const state = aeroState(unit);
  return kind === 'vertical' || !state
    ? [unit.position]
    : hexesAhead(unit, unit.position, takeOffLength(state));
}

/** The runway of a take-off with the bombs of `orders`, or why not. */
export function planRunwayTakeOff(
  log: IOrderLog,
  parked: IUnitGameState,
  orders: Load,
  grid: IHexGrid,
):
  | { readonly ok: true; readonly strip: readonly IHexCoordinate[] }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly obstacle?: IRunwayObstacle;
    } {
  const ready = readyToTakeOff(parked, orders);
  if (typeof ready === 'string') return { ok: false, reason: ready };
  const { state, unit } = ready;
  if (effectiveSafeThrust(state) <= 0)
    return { ok: false, reason: 'It has no thrust' };
  const strip = takeOffStrip(unit, 'runway');
  const obstacle = firstObstacle(
    unit,
    strip,
    unitsKnownTo(log, unit),
    grid,
    true,
  );
  return obstacle
    ? { ok: false, reason: runwayRefusal(strip, obstacle), obstacle }
    : { ok: true, strip };
}

/** The roll of a vertical take-off with the bombs of `orders`, or why not. */
export function planVerticalTakeOff(
  parked: IUnitGameState,
  orders: Load,
  grid: IHexGrid,
): TakeOffPlan {
  const ready = readyToTakeOff(parked, orders);
  if (typeof ready === 'string') return refused(ready);
  const { state, unit } = ready;
  if (unit.unitType === UnitType.CONVENTIONAL_FIGHTER && !state.vstol)
    return refused('A conventional fighter needs VSTOL gear for it');
  const thrust = effectiveSafeThrust(state);
  if (thrust < VERTICAL_THRUST)
    return refused(`It needs ${VERTICAL_THRUST} thrust and has ${thrust}`);
  return {
    ok: true,
    targetNumber: controlRollTarget(
      unit,
      state,
      takeOffModifier(unit, state, grid),
    ),
    secondTarget: controlRollTarget(unit, state, 0),
  };
}

/**
 * What a roll that misses by `margin` costs, once the second roll it may be
 * given has failed too; 0 when it still takes off.
 */
export function takeOffDamage(margin: number, secondPassed: boolean): number {
  if (margin < 3 || (margin < 5 && secondPassed)) return 0;
  if (margin < 5) return 20;
  return margin < 6 ? 50 : 100;
}

/** The move of an aircraft that leaves the ground, or fails to. */
function takeOffEvent(
  log: ICombatLog,
  { facing, id, position }: IUnitGameState,
  takeOff: ITakeOffMove,
  path: readonly IHexCoordinate[],
  orders: IAircraftOrders,
) {
  const to = path.at(-1) ?? position;
  return createMovementDeclaredEvent({
    gameId: log.id,
    sequence: log.events.length,
    turn: log.currentState.turn,
    unitId: id,
    from: position,
    to,
    facing,
    movementType: takeOff.failed ? MovementType.Stationary : MovementType.Walk,
    mpUsed: 0,
    heatGenerated: 0,
    path,
    options: {
      hexesMoved: 0,
      takeOff,
      ...(takeOff.failed
        ? {}
        : {
            flight: flightRecord(
              {
                path: [to],
                facings: [facing],
                velocity: 1,
                altitude: 1,
                straightHexes: 0,
                thrust: 0,
                thrustInOneHex: 0,
                thrustByHex: [],
                overThrust: false,
                leftMap: false,
              },
              orders,
            ),
          }),
    },
  });
}

/** Take off over the runway ahead, which calls for no roll. */
function appendRunwayTakeOff<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  orders: IAircraftOrders,
  grid: IHexGrid,
): TakenOff<Log> {
  const plan = planRunwayTakeOff(log, unit, orders, grid);
  if (!plan.ok) return plan;
  const path = [unit.position, ...plan.strip];
  return {
    ok: true,
    log: appendEvent(
      log,
      takeOffEvent(log, unit, { kind: 'runway' }, path, orders),
    ),
  };
}

type TakenOff<Log> =
  | { readonly ok: true; readonly log: Log }
  | { readonly ok: false; readonly reason: string };

/** Take off the way `orders` say, or say why it cannot. */
export function appendTakeOff<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  orders: IAircraftOrders,
  grid: IHexGrid,
  d6Roller: D6Roller,
): TakenOff<Log> {
  const unit = log.currentState.units[unitId];
  if (!unit) return { ok: false, reason: 'Unknown unit' };
  return orders.takeOff === 'runway'
    ? appendRunwayTakeOff(log, unit, orders, grid)
    : appendVerticalTakeOff(log, unit, orders, grid, d6Roller);
}

/**
 * Roll for a vertical take-off and record the move. An aircraft that fails is
 * struck from behind in groups of 5 and stays on the ground; every miss of the
 * first roll damages the landing gear, even one it takes off with.
 */
function appendVerticalTakeOff<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  orders: IAircraftOrders,
  grid: IHexGrid,
  d6Roller: D6Roller,
): TakenOff<Log> {
  const plan = planVerticalTakeOff(unit, orders, grid);
  if (!plan.ok) return plan;
  let current = log;
  const roll = (targetNumber: number, reason: string): number => {
    const rolled = appendPilotingRoll(
      current,
      unit,
      { reasonCode: PSRTrigger.TakeOff, reason, targetNumber },
      d6Roller,
    );
    current = rolled.log;
    return rolled.margin;
  };

  const margin = roll(plan.targetNumber, 'vertical take-off');
  const secondPassed =
    (margin === 3 || margin === 4) &&
    roll(plan.secondTarget, 'keeping it steady') <= 0;
  const damage = takeOffDamage(margin, secondPassed);
  const takeOff: ITakeOffMove = {
    kind: 'vertical',
    ...(damage > 0 ? { failed: true as const } : {}),
    ...(margin > 0 ? { gearHit: true as const } : {}),
  };
  current = appendEvent(
    current,
    takeOffEvent(current, unit, takeOff, [unit.position], orders),
  );
  if (damage > 0) {
    current = struckInGroupsEvents(
      current,
      {
        targetId: unit.id,
        sourceId: unit.id,
        groups: splitPhysicalDamageIntoClusters(damage),
        arc: FiringArc.Rear,
        fromFront: true,
        table: 'normal',
      },
      { d6Roller, grid },
    ).reduce(appendEvent, current);
  }
  return { ok: true, log: current };
}

/**
 * The computer's take-off: over a runway if there is one, else straight up at
 * better than even odds, as MegaMek's computer does (Caspar.java:156,
 * :270-283), with its bombs if it can.
 */
export function chooseTakeOff(
  log: IOrderLog,
  unit: IUnitGameState,
  grid: IHexGrid,
  bombs?: IBombLoad,
): IAircraftOrders | undefined {
  if (!isLandedAircraft(unit)) return undefined;
  for (const load of [...(bombs ? [{ bombs }] : []), {}]) {
    if (planRunwayTakeOff(log, unit, load, grid).ok)
      return { ...takeOffOrders('runway'), ...load };
    const plan = planVerticalTakeOff(unit, load, grid);
    if (plan.ok && plan.targetNumber <= COMPUTER_DARES)
      return { ...takeOffOrders('vertical'), ...load };
  }
  return undefined;
}
