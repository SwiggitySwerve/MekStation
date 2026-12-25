import { STAND_UP_HEAT } from '@/constants/heat';
import {
  GameEventType,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameState,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IPSRResolvedPayload,
  type IUnitGameState,
  type IUnitStoodPayload,
} from '@/types/gameplay';

import { tracksHeat } from '../damage/plasmaCannon';
import { movementAttemptsStandUp } from '../standUpRules';
import { isExplicitQuadVeeVehicleMode } from './runtimeConversionMode';

/**
 * Heat one try to stand costs this unit. A unit without a heat scale pays
 * nothing, nor does an IndustrialMech on a combustion or fuel cell engine
 * (MegaMek 48fcb2f64 MovePathHandler.java:3040-3047).
 */
export function standUpHeatCost(
  unit: Pick<IUnitGameState, 'combatState' | 'standsWithoutHeat'> & {
    readonly unitType?: IUnitGameState['unitType'];
  },
): number {
  return tracksHeat(unit) && !unit.standsWithoutHeat ? STAND_UP_HEAT : 0;
}

/**
 * Whether getting out of hull-down is a 'Mech getting up (Entity.java:9074-9110),
 * not a QuadVee in vehicle mode driving out.
 */
function getsUpFromHullDown(
  unit: Parameters<typeof isExplicitQuadVeeVehicleMode>[0],
): boolean {
  return !isExplicitQuadVeeVehicleMode(unit);
}

/** Whether a move order makes the unit get up: from prone or from hull-down. */
export function getsUpForOrder(
  unit: Pick<IUnitGameState, 'prone' | 'hullDown'> &
    Parameters<typeof isExplicitQuadVeeVehicleMode>[0],
  movementType: MovementType,
): boolean {
  return (
    movementAttemptsStandUp(unit, movementType) ||
    (unit.hullDown === true &&
      movementType !== MovementType.Jump &&
      movementType !== MovementType.Stationary &&
      getsUpFromHullDown(unit))
  );
}

/**
 * Heat of the unit's tries to get up this turn, which no declaration records:
 * each try to stand, passed or failed (MovePathHandler.java:3037-3047), and
 * each move that left hull-down. A unit that cannot stand at all has not tried
 * (MoveStep.java:2622-2676).
 */
export function standUpTryHeat(
  turnEvents: readonly IGameEvent[],
  unit: IUnitGameState,
): number {
  const unitId = unit.id;
  const tries = turnEvents.filter((event) => {
    if (event.type === GameEventType.MovementDeclared) {
      const move = event.payload as IMovementDeclaredPayload;
      // A declaration that records a stand has that try's own event.
      return (
        move.unitId === unitId &&
        move.hullDownExitAttempt === true &&
        move.standUpAttempt !== true &&
        getsUpFromHullDown(unit)
      );
    }
    if (event.type === GameEventType.PSRResolved) {
      const roll = event.payload as IPSRResolvedPayload;
      return (
        roll.unitId === unitId &&
        roll.reasonCode === PSRTrigger.StandingUp &&
        roll.automaticFailure !== true
      );
    }
    if (event.type !== GameEventType.UnitStood) return false;
    const stood = event.payload as IUnitStoodPayload;
    // Any other stand has its roll above.
    return (
      stood.unitId === unitId && stood.automaticSuccessReason !== undefined
    );
  });
  return tries.length * standUpHeatCost(unit);
}

/**
 * Whether the heat of a move waits for the Heat phase, as in MegaMek
 * (Entity.java:6125, HeatResolver.java:503). A battle recorded before players'
 * battles did so added it with the move.
 */
export function movementHeatWaits(
  state: Pick<IGameState, 'directResolution' | 'movementHeatWaits'>,
): boolean {
  return Boolean(state.movementHeatWaits || state.directResolution);
}

/** The unit's heat once a move, or its correction, made `change`. */
export function heatWithMove(
  state: IGameState,
  unit: IUnitGameState,
  change: number,
): number {
  return movementHeatWaits(state) ? unit.heat : unit.heat + change;
}

/** Read the committed heat before any conversion or movement reserves were cleared.
 * A move cut short counts the kind it had reached (`kindReached.ts`).
 * A zero is authoritative. An absent declaration leaves fallback to the caller. */
export function declaredMovementHeatForUnit(
  turnEvents: readonly IGameEvent[],
  unitId: string,
): number | undefined {
  const declarations = turnEvents.filter(
    (event) =>
      event.type === GameEventType.MovementDeclared && event.actorId === unitId,
  );
  if (declarations.length === 0) return undefined;
  const cutShort = turnEvents.reduce(
    (total, event) =>
      event.type === GameEventType.MovementInterrupted &&
      event.actorId === unitId
        ? total +
          ((event.payload as IMovementInterruptedPayload).heatChange ?? 0)
        : total,
    0,
  );
  // Orders given after a fall record what they add to the first one.
  return declarations.reduce((total, event, index) => {
    const payload = event.payload as IMovementDeclaredPayload;
    return index === 0 || payload.afterFall
      ? total + payload.heatGenerated
      : total;
  }, cutShort);
}
