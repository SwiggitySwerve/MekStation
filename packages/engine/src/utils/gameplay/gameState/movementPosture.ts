/**
 * The stance a move leaves its unit in. The battle's reducers and the replay
 * map both read it here.
 */
import {
  MovementType,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IUnitGameState,
} from '@/types/gameplay';

/** What the rule reads of a unit; the replay map holds no more than this. */
interface IStance {
  readonly prone?: boolean;
  readonly hullDown?: boolean;
  readonly goingProne?: boolean;
}
interface IDropping {
  readonly goingProne?: boolean;
  readonly isStuck?: boolean;
  readonly destroyed?: boolean;
}

/** The stance a declared move gives at once, and the drop it leaves for later. */
export function declaredPosture(
  unit: IStance,
  payload: IMovementDeclaredPayload,
): Partial<IUnitGameState> {
  const wentProne =
    payload.steps?.some((step) => step.kind === 'goProne') ?? false;
  const ordered = payload.goProneAttempt === true || wentProne;
  // A move that leaves its hex drops the unit when it ends
  // (MovePathHandler.java:5088-5120), so the checks on the way see it standing.
  const dropsAtEnd = ordered && (payload.path?.length ?? 0) > 1;
  const goProneMovement = ordered && !dropsAtEnd;
  const prone =
    payload.hullDownEntryAttempt === true
      ? false
      : goProneMovement
        ? true
        : // A unit that stays down is prone, unless it is hull down.
          payload.stayProne === true
          ? unit.hullDown !== true
          : payload.standUpAttempt === true
            ? payload.standUpSucceeded !== true
            : unit.prone && payload.movementType !== MovementType.Stationary
              ? false
              : unit.prone;
  const hullDown =
    payload.hullDownEntryAttempt === true
      ? true
      : goProneMovement
        ? false
        : payload.stayProne === true
          ? unit.hullDown
          : payload.hullDownExitAttempt === true
            ? false
            : payload.standUpAttempt === true &&
                payload.standUpSucceeded === true
              ? false
              : unit.hullDown &&
                  payload.movementType !== MovementType.Stationary &&
                  payload.standUpAttempt !== true
                ? false
                : unit.hullDown;
  return {
    prone,
    hullDown,
    ...(goProneMovement ? { infernoBurning: false } : {}),
    ...(dropsAtEnd
      ? { goingProne: true as const }
      : unit.goingProne
        ? { goingProne: undefined }
        : {}),
  };
}

/**
 * The drop that ends a move (MovePathHandler.java:5096-5120), unless the unit
 * bogged down or was destroyed on the way.
 */
export function endOfMoveProne(unit: IDropping): Partial<IUnitGameState> {
  if (!unit.goingProne) return {};
  return unit.isStuck || unit.destroyed
    ? { goingProne: undefined }
    : {
        goingProne: undefined,
        prone: true,
        hullDown: false,
        hullDownEnteredBackwards: false,
        infernoBurning: false,
      };
}

/**
 * What a move broken off does to the stance. A fall leaves the unit prone at
 * once, before the event that says it fell. A move cut short never reaches the
 * drop that was to end it. A mine, or mines found on the way, only break off
 * the order: the rest of the route is walked and the unit drops at its end
 * (MovePathHandler.java:4095-4110, MovePath.java:925-928).
 */
export function postureAfterInterruption(
  unit: IDropping,
  cause: IMovementInterruptedPayload['cause'],
): Partial<IUnitGameState> {
  if (cause === 'mine' || cause === 'probe') return endOfMoveProne(unit);
  return {
    ...(cause === 'fall' ? { prone: true } : {}),
    ...(unit.goingProne ? { goingProne: undefined } : {}),
  };
}
