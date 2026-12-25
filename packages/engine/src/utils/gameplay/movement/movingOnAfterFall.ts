/**
 * Moving on after a fall, a sideslip or a mine. With `falls_end_movement` off (the
 * default, MegaMek GameOptions.java:292), a unit that fell during its own move
 * acts again at once while its MP used is below its run MP, unless it jumped or
 * stood carefully (MovePathHandler.java:1868-1900). A failed stand-up is such
 * a fall too (MovePathHandler.java:3037-3063); a skid ends the turn (:3660).
 * A vehicle whose sideslip leaves it MP acts again too, unless it is destroyed
 * or is a VTOL or WiGE back on the ground (MovePathHandler.java:3769-3785).
 * So does a unit that set off a mine before its last step (:4103), or whose
 * probe found hidden mines on the way (:4042, :1888).
 * The unit keeps the MP and hexes it used (MoveStep.java:1053-1054).
 */
import { getHeatMovementPenalty } from '@/constants/heat';
import {
  MovementType,
  type Facing,
  type IGameSession,
  type IHexCoordinate,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IUnitGameState,
  type StandUpMode,
} from '@/types/gameplay';

import { isActivationComplete } from '../gameSessionActivation';
import { isGyroDestroyedForType } from '../gyroRules';
import { hexEquals } from '../hexMath';
import { getMaxMP } from './calculations';
import { declaredMovementHeatForUnit } from './declaredHeat';
import { resolveMovementCapabilityWithUnitLegProfile } from './lateralShift';
import { resolveRuntimeMovementCapability } from './runtimeCapability';
import { getStandingCost } from './validation';
import { drivenVehicle } from './vehicleControlChecks';

/** MP the turn's move had used when it was cut short; reserved from the next. */
export function mpSpentBeforeFall(
  unit: Pick<IUnitGameState, 'movingOnAfterFall'>,
): number {
  return unit.movingOnAfterFall?.mpSpent ?? 0;
}

/** What a player reads for that MP, or null when the move was not cut short. */
export function cutShortMoveLabel(
  unit: Pick<IUnitGameState, 'movingOnAfterFall' | 'combatState'>,
): string | null {
  if (mpSpentBeforeFall(unit) === 0) return null;
  if (unit.movingOnAfterFall?.mine) return 'the move over the mine';
  if (unit.movingOnAfterFall?.probe) return 'the move that found mines';
  return unit.combatState?.kind === 'vehicle'
    ? 'the move before the sideslip'
    : 'the move before the fall';
}

/**
 * Why an order cannot follow a fall, a sideslip, a mine or found mines: it
 * cannot jump, nor change facing without moving. MegaMek refuses a jump while prone
 * (MoveStep.java:2276) and gives no next turn after one (MovePathHandler.java:1882).
 */
export function movingOnRefusal(
  unit: Pick<IUnitGameState, 'movingOnAfterFall' | 'position' | 'facing'>,
  movementType: MovementType,
  standUpMode?: StandUpMode,
  order?: { readonly to?: IHexCoordinate; readonly facing?: Facing },
): string | null {
  if (!unit.movingOnAfterFall) return null;
  if (
    movementType === MovementType.Stationary &&
    ((order?.to && !hexEquals(order.to, unit.position)) ||
      (order?.facing !== undefined && order.facing !== unit.facing))
  ) {
    return 'A unit moving on after its first move must move or end its move';
  }
  if (movementType === MovementType.Jump) {
    return 'A unit moving on after its first move cannot jump';
  }
  return standUpMode === 'careful'
    ? carefulStandRefusal(mpSpentBeforeFall(unit))
    : null;
}

/** No careful stand after more than 1 MP (MoveStep.java:2688). */
export function carefulStandRefusal(mpSpent: number): string | null {
  return mpSpent > 1 ? 'Too much MP used for a careful stand' : null;
}

/** The unit's MP now, after its damaged legs or motive system and heat. */
export function maxMPNow(
  unit: IUnitGameState,
  capability: IMovementCapability,
): {
  readonly walkMP: number;
  readonly runMP: number;
  readonly legs: IMovementCapability;
} {
  const runtime =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  const legs =
    resolveMovementCapabilityWithUnitLegProfile(unit, runtime) ?? runtime;
  const penalty = getHeatMovementPenalty(unit.heat);
  return {
    walkMP: getMaxMP(legs, MovementType.Walk, penalty),
    runMP: getMaxMP(legs, MovementType.Run, penalty),
    legs,
  };
}

/** Whether the MP left after what the turn used pays for standing up. */
export function mayStandAfterFall(
  unit: IUnitGameState,
  capability: IMovementCapability,
  standUpMode?: StandUpMode,
): boolean {
  const { runMP, legs } = maxMPNow(unit, capability);
  return runMP - mpSpentBeforeFall(unit) >= getStandingCost(legs, standUpMode);
}

/**
 * Whether the unit still acts after its move was cut short: it has used less
 * than its run MP. A prone 'Mech with a destroyed gyro can only turn one
 * hexside, so it must have used none (MoveStep.java:2626-2638).
 */
export function mayMoveOnAfterFall(
  unit: IUnitGameState | undefined,
  capability: IMovementCapability | null | undefined,
  optionalRules?: readonly string[],
): boolean {
  if (!unit?.movingOnAfterFall || !capability) return false;
  if (
    unit.destroyed ||
    unit.shutdown ||
    !unit.pilotConscious ||
    unit.hasEjected ||
    unit.hasRetreated ||
    unit.isStuck === true ||
    isActivationComplete(unit)
  ) {
    return false;
  }
  const vehicle = drivenVehicle(unit);
  if (
    (vehicle?.mode === 'vtol' || vehicle?.mode === 'wige') &&
    (vehicle.state.altitude ?? 0) === 0
  ) {
    return false;
  }
  const spent = mpSpentBeforeFall(unit);
  if (maxMPNow(unit, capability).runMP <= spent) return false;
  return !(
    unit.prone &&
    spent > 0 &&
    unit.componentDamage &&
    isGyroDestroyedForType(unit.componentDamage, unit.gyroType, {
      optionalRules,
    })
  );
}

/**
 * What an order records of the whole turn. After a fall that is the hexes of
 * every order together and only the heat this one adds; otherwise it is the
 * order's own figures. A failed stand never lowers the heat already built.
 */
export function orderOfTheTurn(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  unit: IUnitGameState,
  order: {
    readonly heatGenerated: number;
    readonly hexesMoved?: number;
    readonly standFailed?: boolean;
  },
): {
  readonly heatGenerated: number;
  readonly hexesMoved?: number;
  readonly afterFall?: true;
} {
  const carried = unit.movingOnAfterFall;
  if (!carried) {
    return {
      heatGenerated: order.heatGenerated,
      hexesMoved: order.hexesMoved,
    };
  }
  const { turn } = session.currentState;
  const built =
    declaredMovementHeatForUnit(
      session.events.filter((event) => event.turn === turn),
      unit.id,
    ) ?? 0;
  const whole = order.standFailed
    ? Math.max(order.heatGenerated, built)
    : order.heatGenerated;
  return {
    heatGenerated: whole - built,
    hexesMoved: (order.hexesMoved ?? 0) + carried.hexesMoved,
    afterFall: true,
  };
}

/**
 * A failed stand-up is a fall the unit may move on from
 * (MovePathHandler.java:3037-3063), a careful one is not (:1878). Any other
 * order replaces what an earlier fall left.
 */
export function movingOnAfterOrder(
  unit: IUnitGameState,
  payload: IMovementDeclaredPayload,
): Pick<IUnitGameState, 'movingOnAfterFall'> {
  if (
    payload.standUpAttempt === true &&
    payload.standUpSucceeded === false &&
    payload.standUpMode !== 'careful'
  ) {
    return {
      movingOnAfterFall: {
        mpSpent: payload.mpUsed,
        hexesMoved: payload.hexesMoved ?? 0,
      },
    };
  }
  return unit.movingOnAfterFall ? { movingOnAfterFall: undefined } : {};
}

/**
 * What standing in place records. MP used before a fall counts, and more MP
 * than the walk has is a run.
 */
export function standInPlaceAfterFall(
  unit: IUnitGameState,
  walkMP: number,
  order: { readonly movementType: MovementType; readonly mpUsed: number },
): { readonly movementType: MovementType; readonly mpUsed: number } {
  const carried = mpSpentBeforeFall(unit);
  const mpUsed = carried + order.mpUsed;
  return {
    movementType:
      mpUsed > walkMP && order.movementType === MovementType.Walk
        ? MovementType.Run
        : order.movementType,
    mpUsed,
  };
}
