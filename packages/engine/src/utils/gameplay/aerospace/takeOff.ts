/**
 * An aircraft that leaves the ground. Straight up it needs no runway, but a
 * piloting roll. MegaMek 48fcb2f64 IAero.java:441-497 and :762-785,
 * TWGameManager.java:9029-9115, MovePathHandler.java:988-1009.
 */
import type {
  IBombLoad,
  IHexGrid,
  ITakeOffMove,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, MovementType, PSRTrigger } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IAircraftOrders } from './flightState';
import type { IAerospaceCombatState } from './state';

import { roll2d6, type D6Roller } from '../diceTypes';
import { struckInGroupsEvents } from '../fallOnUnit';
import { createPSRResolvedEvent } from '../gameEvents';
import { createMovementDeclaredEvent } from '../gameEvents/movementDeclared';
import { appendEvent } from '../gameSessionEvents';
import { getHex } from '../hexGrid';
import { hexNeighbor } from '../hexMath';
import { splitPhysicalDamageIntoClusters } from '../physicalAttacks';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { loadBlockedReason, withBombs } from './bombs';
import { controlRollTarget } from './controlRoll';
import { flightRecord } from './flightState';
import { aeroState, isInFlight } from './flightStatus';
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
  const ground = terrainFeaturesFromString(
    getHex(grid, unit.position)?.terrain ?? '',
  ).map(({ type }) => type);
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

/** The roll of a vertical take-off with the bombs of `orders`, or why not. */
export function planVerticalTakeOff(
  parked: IUnitGameState,
  orders: Pick<IAircraftOrders, 'bombs' | 'bayBombs'>,
  grid: IHexGrid,
): TakeOffPlan {
  if (!isLandedAircraft(parked))
    return refused('Only an aircraft on the ground takes off');
  const overload = loadBlockedReason(parked, orders);
  if (overload) return refused(overload);
  const unit = withBombs(parked, orders);
  const state = aeroState(unit);
  if (!state) return refused('Only an aircraft on the ground takes off');
  if (unit.shutdown) return refused('It is shut down');
  if (!unit.pilotConscious) return refused('The pilot is unconscious');
  if (state.spheroid) return refused('A spheroid craft cannot take off yet');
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

/**
 * Roll for a vertical take-off and record the move. An aircraft that fails is
 * struck from behind in groups of 5 and stays on the ground; every miss of the
 * first roll damages the landing gear, even one it takes off with.
 */
export function appendVerticalTakeOff<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  orders: IAircraftOrders,
  grid: IHexGrid,
  d6Roller: D6Roller,
):
  | { readonly ok: true; readonly log: Log }
  | { readonly ok: false; readonly reason: string } {
  const unit = log.currentState.units[unitId];
  if (!unit) return { ok: false, reason: 'Unknown unit' };
  const plan = planVerticalTakeOff(unit, orders, grid);
  if (!plan.ok) return plan;
  const { phase, turn } = log.currentState;
  let current = log;
  const roll = (targetNumber: number, reason: string): number => {
    const { total } = roll2d6(d6Roller);
    current = appendEvent(
      current,
      createPSRResolvedEvent({
        gameId: current.id,
        sequence: current.events.length,
        turn,
        phase,
        unitId,
        reasonCode: PSRTrigger.TakeOff,
        reason,
        targetNumber,
        roll: total,
        modifiers: targetNumber - (unit.piloting ?? 5),
        passed: total >= targetNumber,
      }),
    );
    return targetNumber - total;
  };

  const margin = roll(plan.targetNumber, 'vertical take-off');
  const secondPassed =
    (margin === 3 || margin === 4) &&
    roll(plan.secondTarget, 'keeping it steady') <= 0;
  const damage = takeOffDamage(margin, secondPassed);
  const { facing, position } = unit;
  const takeOff: ITakeOffMove = {
    kind: 'vertical',
    ...(damage > 0 ? { failed: true as const } : {}),
    ...(margin > 0 ? { gearHit: true as const } : {}),
  };
  current = appendEvent(
    current,
    createMovementDeclaredEvent({
      gameId: current.id,
      sequence: current.events.length,
      turn,
      unitId,
      from: position,
      to: position,
      facing,
      movementType: damage > 0 ? MovementType.Stationary : MovementType.Walk,
      mpUsed: 0,
      heatGenerated: 0,
      path: [position],
      options: {
        hexesMoved: 0,
        takeOff,
        ...(damage > 0
          ? {}
          : {
              flight: flightRecord(
                {
                  path: [position],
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
    }),
  );
  if (damage > 0) {
    current = struckInGroupsEvents(
      current,
      {
        targetId: unitId,
        sourceId: unitId,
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
 * The computer's take-off: straight up at better than even odds, as MegaMek's
 * computer does (Caspar.java:156, :270-283), with its bombs if it can.
 */
export function chooseTakeOff(
  unit: IUnitGameState,
  grid: IHexGrid,
  bombs?: IBombLoad,
): IAircraftOrders | undefined {
  if (!isLandedAircraft(unit)) return undefined;
  const orders: IAircraftOrders = {
    velocity: 1,
    altitude: 1,
    turns: [],
    takeOff: 'vertical',
  };
  return [...(bombs ? [{ ...orders, bombs }] : []), orders].find((each) => {
    const plan = planVerticalTakeOff(unit, each, grid);
    return plan.ok && plan.targetNumber <= COMPUTER_DARES;
  });
}
