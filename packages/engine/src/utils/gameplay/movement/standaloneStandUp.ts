import type {
  IGameEvent,
  IGameSession,
  IMovementCapability,
  IUnitGameState,
  IUnitStoodPayload,
  StandUpMode,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { getHullDownExitCost } from './hullDownExit';
import { getStandingCost } from './validation';

/**
 * Standing/hull-down-exit posture MP and `hasJustStood` accounting shared by
 * reachability projection, commit validation, intent composer preview, and
 * human movement execution.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`:
 *   standing costs 2 MP (1 MP when `runMP == 1`) and sets `hasJustStood`.
 * - `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`:
 *   careful stand costs `walkMP` (when `walkMP > 2`) and sets `hasJustStood`.
 * - `megamek/src/megamek/common/moves/TurnStep.java:77-79`:
 *   turns cost 0 MP while `isHasJustStood()` is true.
 * - `megamek/src/megamek/common/moves/MoveStep.java:575,1002`:
 *   `hasJustStood` persists across pre-move steps and clears on first hex entry.
 */
interface IStandingPostureAccounting {
  readonly standingCost: number;
  readonly startsAfterStanding: boolean;
  readonly stoodEarlierInPhase: boolean;
}

function eventTargetsUnit(event: IGameEvent, unitId: string): boolean {
  if (event.actorId === unitId) return true;
  const payload = event.payload as { readonly unitId?: string } | undefined;
  return payload?.unitId === unitId;
}

function eventConsumesStandaloneStand(
  event: IGameEvent,
  unitId: string,
): boolean {
  switch (event.type) {
    case GameEventType.MovementDeclared:
    case GameEventType.MovementLocked:
    case GameEventType.UnitFell:
    case GameEventType.UnitDestroyed:
    case GameEventType.UnitEjected:
    case GameEventType.UnitRetreated:
      return eventTargetsUnit(event, unitId);
    default:
      return false;
  }
}

/**
 * Whether `unitId` succeeded at a standalone stand-up (`UnitStood`) in the
 * current turn's Movement phase and has not yet consumed that standing state
 * via a movement declaration, lock, fall, or terminal unit event.
 */
export function hasPendingStandaloneStandUp(
  session: IGameSession | null | undefined,
  unitId: string | null | undefined,
  endExclusive = session?.events.length ?? 0,
): boolean {
  if (!session || !unitId) return false;
  if (session.currentState.phase !== GamePhase.Movement) return false;

  const unit = session.currentState.units[unitId];
  if (
    !unit ||
    unit.prone === true ||
    unit.hullDown === true ||
    unit.destroyed === true ||
    unit.lockState === LockState.Locked ||
    unit.lockState === LockState.Revealed
  ) {
    return false;
  }

  const currentTurn = session.currentState.turn;
  let stood = false;
  const limit = Math.min(endExclusive, session.events.length);
  for (let index = 0; index < limit; index++) {
    const event = itemAt(session.events, index);
    if (event.turn !== currentTurn || event.phase !== GamePhase.Movement) {
      continue;
    }
    if (event.type === GameEventType.UnitStood) {
      const payload = event.payload as IUnitStoodPayload;
      if (payload.unitId === unitId) stood = true;
    } else if (eventConsumesStandaloneStand(event, unitId)) {
      stood = false;
    }
  }
  return stood;
}

type MovementPosture = Pick<IUnitGameState, 'prone' | 'hullDown'>;

/** MegaMek 48fcb2f64 MoveStep.java:2276-2285 and StartJumpStep.java:61.
 * A jump starts a move. A preceding stand has already started this move.
 */
export function jumpPostureBlockedReason(
  unit: MovementPosture,
  hasJustStood = false,
): string | undefined {
  if (unit.prone) return 'Unit is prone and must stand before jumping';
  if (unit.hullDown) return 'Unit is hull-down and must stand before jumping';
  if (hasJustStood) return 'Unit cannot jump after standing up this turn';
  return undefined;
}

export function resolveStandingPostureAccounting(input: {
  readonly unit: MovementPosture;
  readonly capability: IMovementCapability;
  readonly movementType: MovementType;
  readonly standUpMode?: StandUpMode;
  readonly hasJustStood?: boolean;
}): IStandingPostureAccounting {
  const { unit, capability, movementType } = input;
  const standUpMode = input.standUpMode ?? 'normal';
  const stoodEarlierInPhase =
    input.hasJustStood === true &&
    unit.prone !== true &&
    unit.hullDown !== true;

  if (movementType === MovementType.Stationary) {
    return {
      standingCost: 0,
      startsAfterStanding: false,
      stoodEarlierInPhase,
    };
  }

  if (movementType === MovementType.Jump) {
    const standingCost = unit.prone
      ? getStandingCost(capability, standUpMode)
      : stoodEarlierInPhase
        ? getStandingCost(capability, 'normal')
        : 0;
    return {
      standingCost,
      startsAfterStanding: false,
      stoodEarlierInPhase,
    };
  }

  const standingCost = unit.prone
    ? getStandingCost(capability, standUpMode)
    : stoodEarlierInPhase
      ? getStandingCost(capability, 'normal')
      : getHullDownExitCost(unit, capability, movementType);

  return {
    standingCost,
    startsAfterStanding: standingCost > 0,
    stoodEarlierInPhase,
  };
}
