import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import { GamePhase, type IGameEvent, type IGameState } from '@/types/gameplay';
import { heavyGaussRecoilPsr } from '@/utils/gameplay/heavyGaussRecoil';
import { withPendingPsr } from '@/utils/gameplay/pilotingSkillRolls/pendingRolls';

import { appendPsrTriggeredEvent } from './utils';

/** Queue the piloting roll a heavy Gauss rifle's recoil asks of its firer. */
export function applyHeavyGaussRecoilPSR(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  attackerId: string;
  weaponName: string;
}): IGameState {
  const { attackerId, currentState, events, gameId, weaponName } = options;
  const attacker = currentState.units[attackerId];
  const psr = attacker && heavyGaussRecoilPsr(attacker, weaponName);
  if (!psr) return currentState;
  appendPsrTriggeredEvent({
    events,
    gameId,
    turn: currentState.turn,
    phase: GamePhase.WeaponAttack,
    unitId: attackerId,
    reason: psr.reason,
    additionalModifier: psr.additionalModifier,
    triggerSource: psr.triggerSource,
    actorId: attackerId,
    reasonCode: psr.reasonCode,
    ...(attacker.piloting !== undefined
      ? { basePilotingSkill: attacker.piloting }
      : {}),
  });
  return {
    ...currentState,
    units: {
      ...currentState.units,
      [attackerId]: {
        ...attacker,
        pendingPSRs: [...(attacker.pendingPSRs ?? []), psr],
      },
    },
  };
}

/**
 * Queue pending PSRs produced by the critical-hit resolver so the
 * runner's immediate PSR phase resolves the same crit-origin rolls that
 * replay/session reducers derive from `PSRTriggered` events.
 */
export function applyCriticalPSRTriggers(
  currentState: IGameState,
  criticalEvents: readonly CriticalHitEvent[] | undefined,
): IGameState {
  const psrEvents =
    criticalEvents?.filter((event) => event.type === 'psr_triggered') ?? [];
  if (psrEvents.length === 0) {
    return currentState;
  }

  let updatedState = currentState;
  for (const event of psrEvents) {
    const payload = event.payload;
    const unit = updatedState.units[payload.unitId];
    if (!unit || unit.destroyed || unit.hasRetreated || unit.hasEjected) {
      continue;
    }

    updatedState = {
      ...updatedState,
      units: {
        ...updatedState.units,
        [payload.unitId]: {
          ...unit,
          pendingPSRs: withPendingPsr(unit.pendingPSRs, {
            entityId: payload.unitId,
            reason: payload.reason,
            additionalModifier: payload.additionalModifier,
            triggerSource: payload.triggerSource,
            ...(payload.reasonCode !== undefined
              ? { reasonCode: payload.reasonCode }
              : {}),
            ...(payload.actuatorLeg !== undefined
              ? { actuatorLeg: payload.actuatorLeg }
              : {}),
          }),
        },
      },
    };
  }

  return updatedState;
}
