import { STAND_UP_HEAT } from '@/constants/heat';
import {
  GameEventType,
  PSRTrigger,
  type IGameEvent,
  type IMovementDeclaredPayload,
  type IPSRResolvedPayload,
  type IUnitStoodPayload,
} from '@/types/gameplay';

/**
 * Heat of the unit's tries to stand up, passed or failed, which no
 * declaration records (MegaMek 48fcb2f64 MovePathHandler.java:3037-3047). A
 * unit that cannot stand at all has not tried (MoveStep.java:2622-2676).
 */
export function standUpTryHeat(
  turnEvents: readonly IGameEvent[],
  unitId: string,
): number {
  const tries = turnEvents.filter((event) => {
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
  return tries.length * STAND_UP_HEAT;
}

/** Read the committed heat before any conversion or movement reserves were cleared.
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
  // Orders given after a fall record what they add to the first one.
  return declarations.reduce((total, event, index) => {
    const payload = event.payload as IMovementDeclaredPayload;
    return index === 0 || payload.afterFall
      ? total + payload.heatGenerated
      : total;
  }, 0);
}
