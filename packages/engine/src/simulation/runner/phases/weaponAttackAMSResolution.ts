import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { consumeAmmo } from '@/utils/gameplay/ammoTracking';
import { usableAMSAmmoState } from '@/utils/gameplay/amsEligibility';
import { entryAt } from '@/utils/indexed';

import type { IResolvedAMSInterception } from './weaponAttackAMS';

import { createGameEvent } from './utils';
import { markWeaponFiredForHeat } from './weaponAttackFiringModes';

export function applyAMSInterceptionResult(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  attackerId: string;
  targetId: string;
  incomingWeaponId: string;
  interception: IResolvedAMSInterception | undefined;
  defenderManifest?: CriticalSlotManifest;
}): IGameState {
  const {
    attackerId,
    defenderManifest,
    events,
    gameId,
    incomingWeaponId,
    interception,
    targetId,
  } = options;
  let { currentState } = options;
  if (interception === undefined) {
    return currentState;
  }

  const defender = currentState.units[targetId];
  const ammoStateBefore = defender?.ammoState;
  const requiresAmmoConsumption =
    interception.ammoConsumed > 0 &&
    ammoStateBefore !== undefined &&
    Object.keys(ammoStateBefore).length > 0;
  const defenderForAmmo =
    defender &&
    defenderManifest !== undefined &&
    defenderManifest !== defender.criticalSlotManifest
      ? { ...defender, criticalSlotManifest: defenderManifest }
      : defender;
  const usableAmmo = requiresAmmoConsumption
    ? usableAMSAmmoState(ammoStateBefore, defenderForAmmo)
    : undefined;
  const ammoResult =
    requiresAmmoConsumption && usableAmmo
      ? consumeAmmo(
          usableAmmo,
          targetId,
          interception.ammoWeaponType,
          interception.ammoConsumed,
        )
      : null;

  if (requiresAmmoConsumption && !ammoResult) {
    return currentState;
  }

  currentState = markWeaponFiredForHeat(
    currentState,
    targetId,
    interception.amsWeaponId,
  );

  let ammoBinId: string | undefined;
  let ammoRemaining: number | undefined;
  if (ammoResult && ammoStateBefore) {
    ammoBinId = ammoResult.event.binId;
    ammoRemaining = ammoResult.event.roundsRemaining;
    currentState = {
      ...currentState,
      units: {
        ...currentState.units,
        [targetId]: {
          ...entryAt(currentState.units, targetId),
          ammoState: {
            ...ammoStateBefore,
            [ammoResult.event.binId]: entryAt(
              ammoResult.updatedAmmoState,
              ammoResult.event.binId,
            ),
          },
        },
      },
    };
    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.AmmoConsumed,
        currentState.turn,
        GamePhase.WeaponAttack,
        {
          unitId: targetId,
          binId: ammoResult.event.binId,
          weaponType: ammoResult.event.weaponType,
          roundsConsumed: ammoResult.event.roundsConsumed,
          roundsRemaining: ammoResult.event.roundsRemaining,
        },
        targetId,
      ),
    );
  }

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.AMSInterception,
      currentState.turn,
      GamePhase.WeaponAttack,
      {
        defenderId: targetId,
        targetId,
        attackerId,
        incomingWeaponId,
        amsWeaponId: interception.amsWeaponId,
        resolution: interception.resolution,
        incomingProjectiles: interception.incomingProjectiles,
        projectilesIntercepted: interception.projectilesIntercepted,
        projectilesRemaining: interception.projectilesRemaining,
        ammoConsumed: interception.ammoConsumed,
        roll: interception.roll,
        ...(interception.clusterRoll !== undefined
          ? { clusterRoll: interception.clusterRoll }
          : {}),
        ...(interception.clusterModifier !== undefined
          ? { clusterModifier: interception.clusterModifier }
          : {}),
        ...(interception.modifiedClusterRoll !== undefined
          ? { modifiedClusterRoll: interception.modifiedClusterRoll }
          : {}),
        ...(ammoBinId !== undefined ? { ammoBinId } : {}),
        ...(ammoRemaining !== undefined ? { ammoRemaining } : {}),
      },
      targetId,
    ),
  );

  return currentState;
}
