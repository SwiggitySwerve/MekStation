import {
  PSRTrigger,
  type IGameState,
  type IPhysicalAttackDeclaredPayload,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitFellPayload,
  type IUnitGameState,
  type IUnitStoodPayload,
  type IUnitStuckPayload,
  LockState,
} from '@/types/gameplay';
import { applyFallPosture } from '@/utils/gameplay/movement/fallPosture';
import { clearStuck } from '@/utils/gameplay/movement/stuckState';
import { withDeclaredMovementAttack } from '@/utils/gameplay/physicalAttacks/chargeAndFire';
import { projectPsrTriggerTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';
import { withPendingPsr } from '@/utils/gameplay/pilotingSkillRolls/pendingRolls';

import { releaseChainWhipOnMove } from '../attackLinks';
import { lockStateAfter } from './actionLocking';
import { updateUnitState } from './unitStatePatch';

export function applyPSRTriggered(
  state: IGameState,
  payload: IPSRTriggeredPayload,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => {
    return {
      ...unit,
      pendingPSRs: withPendingPsr(unit.pendingPSRs, {
        entityId: payload.unitId,
        reason: payload.reason,
        additionalModifier: payload.additionalModifier,
        triggerSource: payload.triggerSource,
        ...(payload.reasonCode !== undefined
          ? { reasonCode: payload.reasonCode }
          : {}),
        ...(payload.fallDrop !== undefined
          ? { fallDrop: payload.fallDrop }
          : {}),
        ...(payload.terrainLevel !== undefined
          ? { terrainLevel: payload.terrainLevel }
          : {}),
        ...(payload.actuatorLeg !== undefined
          ? { actuatorLeg: payload.actuatorLeg }
          : {}),
        ...projectPsrTriggerTarget(payload),
      }),
    };
  });
}

export function applyPSRResolved(
  state: IGameState,
  payload: IPSRResolvedPayload,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => {
    const resolved = {
      ...unit,
      pendingPSRs: (unit.pendingPSRs ?? []).filter(
        (psr) => psr.reason !== payload.reason,
      ),
      ...(payload.edgePointsRemaining !== undefined
        ? { edgePointsRemaining: payload.edgePointsRemaining }
        : {}),
    };
    if (
      payload.reasonCode === PSRTrigger.MASCFailure ||
      payload.reasonCode === PSRTrigger.SuperchargerFailure
    ) {
      return applyBoosterCheck(resolved, payload);
    }
    if (
      payload.outOfControl !== undefined &&
      resolved.combatState?.kind === 'aero'
    ) {
      const { state } = resolved.combatState;
      return {
        ...resolved,
        combatState: {
          kind: 'aero' as const,
          state: {
            ...state,
            outOfControl: payload.outOfControl,
            ...(payload.altitudeLost
              ? { altitude: Math.max(0, state.altitude - payload.altitudeLost) }
              : {}),
            controlRollsFailed:
              state.controlRollsFailed + (payload.passed ? 0 : 1),
          },
        },
      };
    }
    // A passed movement-start swamp recovery roll frees the unit (MegaMek
    // TWGameManager.doTryUnstuck); a failed one leaves it stuck.
    return payload.passed && payload.reasonCode === PSRTrigger.SwampUnstuck
      ? clearStuck(resolved)
      : resolved;
  });
}

/**
 * A booster counts as used once its check is rolled. A Supercharger that fails
 * is destroyed; MASC keeps working (TWGameManager.java:6568-6678).
 */
function applyBoosterCheck(
  unit: IUnitGameState,
  payload: IPSRResolvedPayload,
): IUnitGameState {
  if (payload.reasonCode === PSRTrigger.MASCFailure) {
    return { ...unit, mascUsedThisTurn: true };
  }
  return payload.passed || payload.edgeSuperseded
    ? { ...unit, superchargerUsedThisTurn: true }
    : {
        ...unit,
        superchargerUsedThisTurn: true,
        hasSupercharger: false,
        activeSupercharger: false,
      };
}

export function applyUnitFell(
  state: IGameState,
  payload: IUnitFellPayload,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => ({
    ...applyFallPosture(unit),
    facing: payload.newFacing,
    pendingPSRs: [],
    ...(payload.edgePointsRemaining !== undefined
      ? { edgePointsRemaining: payload.edgePointsRemaining }
      : {}),
  }));
}

export function applyUnitStuck(
  state: IGameState,
  payload: IUnitStuckPayload,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => ({
    ...unit,
    // A move that bogs down never reaches its hull-down step
    // (MovePathHandler.java:3949, :5124).
    ...(unit.hullDown ? { hullDown: false } : {}),
    isStuck: true,
    ...(payload.canUnstickByJumping === true
      ? { canUnstickByJumping: true }
      : {}),
    pendingPSRs: [],
  }));
}

export function applyUnitStood(
  state: IGameState,
  payload: IUnitStoodPayload,
): IGameState {
  // Standing spends movement points, which lets a chain whip grip go.
  return releaseChainWhipOnMove(
    updateUnitState(state, payload.unitId, (unit) => ({
      ...unit,
      prone: false,
    })),
    payload.unitId,
    1,
  );
}

export function applyPhysicalAttackDeclared(
  state: IGameState,
  payload: IPhysicalAttackDeclaredPayload,
): IGameState {
  return updateUnitState(state, payload.attackerId, (unit) => ({
    ...withDeclaredMovementAttack(unit, payload.attackType),
    lockState: lockStateAfter(state, unit, LockState.Planning),
  }));
}
