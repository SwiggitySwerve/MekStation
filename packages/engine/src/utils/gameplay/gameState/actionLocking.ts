import {
  type IAttackDeclaredPayload,
  type IAttacksRevealedPayload,
  type IAttackLockedPayload,
  type IFacingChangedPayload,
  type IGameEvent,
  type IGameState,
  type IMovementEnhancementActivatedPayload,
  type IMovementDeclaredPayload,
  type IMovementStep,
  type IRuntimeMovementStateChangedPayload,
  type IUnitGameState,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { withStoresLoaded } from '@/utils/gameplay/aerospace/bombs';
import { withStrike } from '@/utils/gameplay/aerospace/flightAttack';
import {
  accumulatedAltitudeControlMovementPatch,
  clearPendingAltitudeControlMovementCost,
} from '@/utils/gameplay/movement/altitudeControlAccounting';
import {
  accumulatedConversionMovementPatch,
  clearPendingConversionMovementCost,
} from '@/utils/gameplay/movement/conversionAccounting';
import { declaredMovementState } from '@/utils/gameplay/movement/declaredMovementState';
import { applyJumpUnstick } from '@/utils/gameplay/movement/stuckState';

import { armsAfterTwist } from '../armFlip';
import { releaseChainWhipOnMove } from '../attackLinks';
import { isTagDesignatorWeapon } from '../designatorMarkers';
import { heatWithMove } from '../movement/declaredHeat';
import { movingOnAfterOrder } from '../movement/movingOnAfterFall';
import { withTurretJamCleared } from '../vehicleTurretLifecycle';
import { withWeaponJamCleared } from '../vehicleWeaponJam';

type CombatStateKind = NonNullable<IUnitGameState['combatState']>['kind'];

/**
 * A declaration leaves a unit planning until its lock. The automatic runner has
 * no lock protocol (its AttackLocked only records a jam cleared), so in its log
 * the unit's lock state stays as it was.
 */
export function lockStateAfter(
  state: IGameState,
  unit: IUnitGameState,
  next: LockState,
): LockState {
  return state.directResolution ? unit.lockState : next;
}

export function applyMovementDeclared(
  state: IGameState,
  payload: IMovementDeclaredPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }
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
  const hullDownEnteredBackwards =
    payload.hullDownEntryAttempt === true
      ? pathContainsBackwardStep(payload.steps)
      : hullDown === true
        ? unit.hullDownEnteredBackwards
        : false;

  const updatedUnit: IUnitGameState = clearPendingAltitudeControlMovementCost(
    clearPendingConversionMovementCost({
      ...applyJumpUnstick(unit, payload.movementType),
      ...declaredMovementState(payload, unit),
      ...movingOnAfterOrder(unit, payload),
      heat: heatWithMove(state, unit, payload.heatGenerated),
      prone,
      hullDown,
      hullDownEnteredBackwards,
      ...(goProneMovement ? { infernoBurning: false } : {}),
      ...(dropsAtEnd
        ? { goingProne: true as const }
        : unit.goingProne
          ? { goingProne: undefined }
          : {}),
      lockState: lockStateAfter(state, unit, LockState.Planning),
    }),
  );

  return releaseChainWhipOnMove(
    {
      ...state,
      units: withStoresLoaded(
        { ...state.units, [payload.unitId]: updatedUnit },
        payload.unitId,
        payload.flight,
      ),
    },
    payload.unitId,
    payload.mpUsed,
  );
}

function pathContainsBackwardStep(
  steps: readonly IMovementStep[] | undefined,
): boolean {
  return (
    steps?.some(
      (step) => step.kind === 'forward' && step.direction === 'backward',
    ) ?? false
  );
}

export function applyFacingChanged(
  state: IGameState,
  payload: IFacingChangedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }

  const facing = payload.facing ?? unit.facing;
  const secondaryFacing =
    payload.secondaryFacing ??
    (payload.facing !== undefined ? facing : unit.secondaryFacing);

  const updatedUnit: IUnitGameState = {
    ...unit,
    ...armsAfterTwist(unit, payload.secondaryFacing),
    facing,
    ...(secondaryFacing !== undefined ? { secondaryFacing } : {}),
    ...(payload.frontTurretFacing !== undefined
      ? { frontTurretOffset: (payload.frontTurretFacing - facing + 6) % 6 }
      : {}),
    torsoTwist: payload.torsoTwist,
  };

  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: updatedUnit,
    },
  };
}

/** The drop that ends a move, unless the unit bogged down on the way. */
function endOfMoveProne(unit: IUnitGameState): Partial<IUnitGameState> {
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

export function applyMovementLocked(
  state: IGameState,
  event: IGameEvent,
): IGameState {
  const unitId = event.actorId;
  if (!unitId) {
    return state;
  }

  const unit = state.units[unitId];
  if (!unit) {
    return state;
  }

  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        lockState: LockState.Locked,
        ...(unit.movingOnAfterFall ? { movingOnAfterFall: undefined } : {}),
        ...endOfMoveProne(unit),
      },
    },
    activationIndex: state.activationIndex + 1,
  };
}

export function applyRuntimeMovementStateChanged(
  state: IGameState,
  payload: IRuntimeMovementStateChangedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) return state;

  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: applyRuntimeMovementPatch(unit, payload),
    },
  };
}

function applyRuntimeMovementPatch(
  unit: IUnitGameState,
  payload: IRuntimeMovementStateChangedPayload,
): IUnitGameState {
  let next = applyNullableField(unit, payload, 'conversionMode');
  next = applyNullableField(next, payload, 'unitHeight');
  // A squad or platoon that may land records its altitude in the same field.
  next = applyCombatAltitudeField(next, payload, 'vehicleAltitude', [
    'vehicle',
    'squad',
    'platoon',
  ]);
  next = applyCombatAltitudeField(next, payload, 'protoAltitude', ['proto']);
  next = applyLamAirMekAltitudeField(next, payload);
  next = applyNullableField(next, payload, 'infantryMounted');
  next = applyNullableField(next, payload, 'infantryMountHeight');
  return {
    ...next,
    ...accumulatedAltitudeControlMovementPatch(next, payload),
    ...accumulatedConversionMovementPatch(next, payload),
    // A fall that cancels the change (`cancelConversion`): it did not convert.
    ...(payload.source === 'rules_correction' && next.convertedThisTurn
      ? { convertedThisTurn: undefined }
      : {}),
  };
}

function applyNullableField(
  target: IUnitGameState,
  payload: IRuntimeMovementStateChangedPayload,
  key:
    | 'conversionMode'
    | 'unitHeight'
    | 'infantryMounted'
    | 'infantryMountHeight',
): IUnitGameState {
  if (!Object.prototype.hasOwnProperty.call(payload, key)) return target;
  const value = payload[key];
  if (value === null) {
    const { [key]: _removed, ...rest } = target;
    return rest;
  }
  return { ...target, [key]: value };
}

/** Sets the altitude of a unit whose combat state is one of `kinds`. */
function applyCombatAltitudeField(
  target: IUnitGameState,
  payload: IRuntimeMovementStateChangedPayload,
  key: 'vehicleAltitude' | 'protoAltitude',
  kinds: readonly CombatStateKind[],
): IUnitGameState {
  if (!Object.prototype.hasOwnProperty.call(payload, key)) return target;
  const { combatState } = target;
  if (!combatState || !kinds.includes(combatState.kind)) return target;
  return {
    ...target,
    combatState: {
      ...combatState,
      state: {
        ...combatState.state,
        altitude: normalizedVehicleAltitude(payload[key]),
      },
    } as typeof combatState,
  };
}

function applyLamAirMekAltitudeField(
  target: IUnitGameState,
  payload: IRuntimeMovementStateChangedPayload,
): IUnitGameState {
  if (!Object.prototype.hasOwnProperty.call(payload, 'lamAirMekAltitude')) {
    return target;
  }
  return {
    ...target,
    lamAirMekAltitude: normalizedVehicleAltitude(payload.lamAirMekAltitude),
  };
}

function normalizedVehicleAltitude(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

export function applyMovementEnhancementActivated(
  state: IGameState,
  payload: IMovementEnhancementActivatedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }

  const updatedUnit: IUnitGameState =
    payload.enhancement === 'MASC'
      ? { ...unit, activeMASC: true }
      : { ...unit, activeSupercharger: true };

  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: updatedUnit,
    },
  };
}

export function applyAttackDeclared(
  state: IGameState,
  payload: IAttackDeclaredPayload,
): IGameState {
  const unit = state.units[payload.attackerId];
  if (!unit) {
    return state;
  }

  const units = {
    ...state.units,
    [payload.attackerId]: {
      ...unit,
      lockState: lockStateAfter(state, unit, LockState.Planning),
      ...(payload.weaponAttacks?.some((shot) =>
        isTagDesignatorWeapon({ id: shot.weaponId, name: shot.weaponName }),
      ) && { firedTag: true }),
    },
  };
  return {
    ...state,
    units: withStrike(
      units,
      payload.attackerId,
      payload.targetId,
      payload.strafing,
    ),
  };
}

/** A crew that gave up its fire cleared a jam with it. */
function unitAfterActivation(
  unit: IUnitGameState,
  { clearTurretJam, clearedWeaponJam }: IAttackLockedPayload,
): IUnitGameState {
  if (clearedWeaponJam) return withWeaponJamCleared(unit, clearedWeaponJam);
  return clearTurretJam ? withTurretJamCleared(unit) : unit;
}

export function applyAttackLocked(
  state: IGameState,
  event: IGameEvent,
): IGameState {
  const unitId = event.actorId;
  if (!unitId) {
    return state;
  }

  const unit = state.units[unitId];
  if (!unit) {
    return state;
  }

  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unitAfterActivation(unit, event.payload as IAttackLockedPayload),
        lockState: lockStateAfter(state, unit, LockState.Locked),
      },
    },
    activationIndex: state.activationIndex + 1,
  };
}

export function applyAttacksRevealed(
  state: IGameState,
  payload: IAttacksRevealedPayload,
): IGameState {
  const units = { ...state.units };
  for (const unitId of payload.unitIds) {
    const unit = units[unitId];
    if (!unit || unit.lockState !== LockState.Locked) {
      continue;
    }

    units[unitId] = {
      ...unit,
      lockState: LockState.Revealed,
    };
  }

  return {
    ...state,
    units,
  };
}
