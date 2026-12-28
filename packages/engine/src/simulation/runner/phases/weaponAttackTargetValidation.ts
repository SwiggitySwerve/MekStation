import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { isSecondaryTarget } from '@/utils/gameplay/attackTargets';
import { chainWhipTargetBlockedReason } from '@/utils/gameplay/chainWhipHold';
import { primaryTargetLimit } from '@/utils/gameplay/crewSeats';
import { stealthSecondaryTargetBlockedReason } from '@/utils/gameplay/electronicWarfare';
import {
  getUnitLifecycle,
  getUnitOperability,
} from '@/utils/gameplay/unitOperability';
import { entryAt } from '@/utils/indexed';

import { createGameEvent } from './utils';

function invalidTargetDetails(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined,
  targetId: string,
): string | null {
  if (!target) return `Target '${targetId}' does not exist`;
  if (!getUnitOperability(target).onField) {
    const { standing } = getUnitLifecycle(target);
    if (
      standing.kind === 'destroyed' ||
      (standing.kind === 'exited' && standing.destroyed)
    ) {
      return `Target '${targetId}' is destroyed`;
    }
    if (standing.kind === 'exited') {
      return `Target '${targetId}' has ${standing.reason}`;
    }
    return `Target '${targetId}' is not a live unit`;
  }
  if (target.side === attacker.side) {
    return `Target '${targetId}' is on the same side as attacker`;
  }
  return null;
}

function evadingAttackerDetails(
  attacker: IUnitGameState,
  attackerId: string,
): string | null {
  if (!attacker.isEvading) return null;
  return `Attacker '${attackerId}' is evading and cannot fire ranged weapons`;
}

function sprintingAttackerDetails(
  attacker: IUnitGameState,
  attackerId: string,
): string | null {
  if (attacker.sprintedThisTurn !== true) return null;
  return `Attacker '${attackerId}' sprinted and cannot fire ranged weapons`;
}

function emitAttackInvalid(options: {
  currentState: IGameState;
  weaponId: string;
  details: string;
  events: IGameEvent[];
  gameId: string;
  reason: 'InvalidTarget' | 'AttackerEvading' | 'AttackerSprinted';
  targetId: string;
  unitId: string;
}): void {
  const {
    currentState,
    weaponId,
    details,
    events,
    gameId,
    reason,
    targetId,
    unitId,
  } = options;
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.AttackInvalid,
      currentState.turn,
      GamePhase.WeaponAttack,
      {
        attackerId: unitId,
        targetId,
        ...(weaponId ? { weaponId } : {}),
        reason,
        details,
      },
      unitId,
    ),
  );
}

export function validateDeclaredAttackTarget(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  targetId: string;
  firedTargetIds?: readonly string[];
  weaponId: string;
}): { permitted: boolean } {
  const { currentState, weaponId, events, gameId, targetId, unitId } = options;
  const attacker = entryAt(currentState.units, unitId);
  const target = currentState.units[targetId];
  // In order: the first that names a reason refuses the declaration.
  const refusals = [
    {
      reason: 'InvalidTarget',
      details: () =>
        invalidTargetDetails(attacker, target, targetId) ??
        chainWhipTargetBlockedReason(attacker, targetId) ??
        stealthSecondaryTargetBlockedReason(
          target,
          isSecondaryTarget(
            targetId,
            options.firedTargetIds,
            primaryTargetLimit(attacker),
          ),
        ),
    },
    {
      reason: 'AttackerEvading',
      details: () => evadingAttackerDetails(attacker, unitId),
    },
    {
      reason: 'AttackerSprinted',
      details: () => sprintingAttackerDetails(attacker, unitId),
    },
  ] as const;

  for (const refusal of refusals) {
    const details = refusal.details();
    if (!details) continue;
    emitAttackInvalid({
      currentState,
      weaponId,
      details,
      events,
      gameId,
      reason: refusal.reason,
      targetId,
      unitId,
    });
    return { permitted: false };
  }

  return { permitted: true };
}
