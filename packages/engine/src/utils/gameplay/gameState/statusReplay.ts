import {
  LockState,
  type IAMSInterceptionPayload,
  type IAmmoConsumedPayload,
  type IDesignatorMarkerAppliedPayload,
  type IEmpMinefieldEffectAppliedPayload,
  type IGameState,
  type IShutdownCheckPayload,
  type ISpottingDeclaredPayload,
  type IStartupAttemptPayload,
} from '@/types/gameplay';

import { withoutSpentPods } from '../aerospace/podWeapons';
import { addPendingPod } from '../designatorMarkers';
import { withoutShutdown } from '../tasers';
import { updateUnitState } from './unitStatePatch';

export function applyShutdownCheck(
  state: IGameState,
  payload: IShutdownCheckPayload,
): IGameState {
  if (!payload.shutdownOccurred) {
    return state;
  }

  return updateUnitState(state, payload.unitId, (unit) => ({
    ...unit,
    shutdown: true,
    // A shutdown from heat starts up by the usual roll.
    ...(unit.manualShutdown ? { manualShutdown: false } : {}),
  }));
}

export function applyStartupAttempt(
  state: IGameState,
  payload: IStartupAttemptPayload,
): IGameState {
  if (!payload.success) {
    return state;
  }

  return updateUnitState(state, payload.unitId, (unit) => ({
    ...unit,
    // Only the roll against a taser is made for a reactor that was shut down
    // on purpose too, and that one stays down.
    shutdown: unit.manualShutdown === true,
    ...(unit.shock && { shock: withoutShutdown(unit.shock) }),
  }));
}

export function applyEmpMinefieldEffectApplied(
  state: IGameState,
  payload: IEmpMinefieldEffectAppliedPayload,
): IGameState {
  if (payload.effect === 'none') {
    return state;
  }

  return updateUnitState(state, payload.unitId, (unit) => ({
    ...unit,
    ...(payload.effect === 'interference'
      ? { empInterferenceTurns: payload.durationTurns ?? 0 }
      : {}),
    ...(payload.effect === 'shutdown'
      ? {
          shutdown: true,
          empShutdownTurns: payload.durationTurns ?? 0,
        }
      : {}),
  }));
}

/** Sets the rounds left in one bin, after a shot or a GM correction. */
export function applyAmmoConsumed(
  state: IGameState,
  payload: Pick<IAmmoConsumedPayload, 'unitId' | 'binId' | 'roundsRemaining'>,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => {
    const ammoState = unit.ammoState ?? {};
    const bin = ammoState[payload.binId];
    if (!bin) {
      return undefined;
    }

    return withoutSpentPods({
      ...unit,
      ammoState: {
        ...ammoState,
        [payload.binId]: {
          ...bin,
          remainingRounds: payload.roundsRemaining,
        },
      },
    });
  });
}

export function applyAMSInterception(
  state: IGameState,
  payload: IAMSInterceptionPayload,
): IGameState {
  return updateUnitState(state, payload.defenderId, (defender) => ({
    ...defender,
    weaponsFiredThisTurn: [
      ...(defender.weaponsFiredThisTurn ?? []),
      payload.amsWeaponId,
    ],
  }));
}

export function applyDesignatorMarkerApplied(
  state: IGameState,
  payload: IDesignatorMarkerAppliedPayload,
): IGameState {
  return updateUnitState(state, payload.targetId, (target) => {
    if (payload.marker === 'tag') {
      const side = state.units[payload.attackerId]?.side;
      const taggedBy = target.taggedBy ?? [];
      const adds = side !== undefined && !taggedBy.includes(side);
      return target.tagDesignated && !adds
        ? undefined
        : {
            ...target,
            tagDesignated: true,
            ...(adds ? { taggedBy: [...taggedBy, side] } : {}),
          };
    }

    if (!payload.teamId) {
      return undefined;
    }

    // Events written before pods waited for the next turn attach at once.
    if (payload.fromNextTurn) return addPendingPod(target, payload);

    if (payload.marker === 'inarc') {
      const podType = payload.podType ?? 'homing';
      const iNarcPods = target.iNarcPods ?? [];
      if (
        iNarcPods.some(
          (pod) => pod.teamId === payload.teamId && pod.podType === podType,
        )
      ) {
        return undefined;
      }

      return {
        ...target,
        iNarcPods: [
          ...iNarcPods,
          {
            teamId: payload.teamId,
            podType,
            ...(payload.location !== undefined
              ? { location: payload.location }
              : {}),
          },
        ],
      };
    }

    const narcedBy = target.narcedBy ?? [];
    return narcedBy.includes(payload.teamId)
      ? undefined
      : {
          ...target,
          narcedBy: [...narcedBy, payload.teamId],
        };
  });
}

export function applySpottingDeclared(
  state: IGameState,
  payload: ISpottingDeclaredPayload,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => ({
    ...unit,
    isSpotting: true,
    spotTargetId: payload.targetId,
    ...(payload.mayFire ? {} : { lockState: LockState.Locked }),
  }));
}
