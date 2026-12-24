/**
 * Moving on after a fall. With `falls_end_movement` off (the default,
 * MegaMek GameOptions.java:292), a unit that fell during its own move acts
 * again at once while its MP used is below its run MP, unless it jumped or
 * stood carefully (MovePathHandler.java:1868-1900). A failed stand-up is such
 * a fall too (MovePathHandler.java:3037-3063); a skid ends the turn (:3660).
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
import { hexEquals } from '../hexMath';
import { getMaxMP } from './calculations';
import { declaredMovementHeatForUnit } from './declaredHeat';
import { resolveMovementCapabilityWithUnitLegProfile } from './lateralShift';
import { resolveRuntimeMovementCapability } from './runtimeCapability';
import { getStandingCost } from './validation';

/** MP the turn's move had used when a fall ended it; reserved from the next. */
export function mpSpentBeforeFall(
  unit: Pick<IUnitGameState, 'movingOnAfterFall'>,
): number {
  return unit.movingOnAfterFall?.mpSpent ?? 0;
}

/**
 * Why an order cannot follow a fall: only a walk, a run or ending the move
 * where the unit lies can.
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
    return 'A unit moving on after a fall must move or end its move';
  }
  if (
    movementType === MovementType.Jump ||
    movementType === MovementType.Sprint
  ) {
    return 'A unit moving on after a fall may only walk or run';
  }
  // No careful stand after more than 1 MP (MoveStep.java:2688).
  return standUpMode === 'careful' && mpSpentBeforeFall(unit) > 1
    ? 'Too much MP used for a careful stand'
    : null;
}

/**
 * Whether the fallen unit still acts. The engine has no crawl or prone turn
 * order, so it goes on only while the MP left pays for standing up.
 */
export function mayMoveOnAfterFall(
  unit: IUnitGameState | undefined,
  capability: IMovementCapability | null | undefined,
): boolean {
  if (!unit?.movingOnAfterFall || !capability) return false;
  if (
    !unit.prone ||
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
  const runtime =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  const legs =
    resolveMovementCapabilityWithUnitLegProfile(unit, runtime) ?? runtime;
  const runMP = getMaxMP(
    legs,
    MovementType.Run,
    getHeatMovementPenalty(unit.heat),
  );
  return runMP - mpSpentBeforeFall(unit) >= getStandingCost(legs);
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
 * What standing in place records. After a fall the MP already used counts, and
 * may turn the walk into a run.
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
      carried > 0 && mpUsed > walkMP ? MovementType.Run : order.movementType,
    mpUsed,
  };
}
