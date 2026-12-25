import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type { IAttackInvalidPayload } from '@/types/gameplay/GameSessionAttackEvents';

import type { IWeaponIdentityCandidate } from './criticalWeaponManifestStatus';

import { isStrafing } from './aerospace/strafing';
import { createAttackInvalidEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { canFireInSameHex } from './infantry/ranged';
import { chargingAttackerAttackDetails } from './physicalAttacks/chargeAndFire';
import { sessionCombatState } from './unitRosterTypes';
import {
  weaponAttackDistance,
  zeroRangeAttackDetails,
} from './weaponAttackDistance';

export function appendAttackInvalid(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  reason: IAttackInvalidPayload['reason'],
  details: string,
  weaponId?: string,
): IGameSession {
  return appendEvent(
    session,
    createAttackInvalidEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      attackerId,
      targetId,
      reason,
      weaponId,
      details,
    ),
  );
}

export function invalidateSameHexAttack(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  weapons: readonly IWeaponIdentityCandidate[] = [],
  roster?: readonly IWeaponIdentityCandidate[],
): IGameSession | null {
  const { units } = sessionCombatState(session);
  const attacker = units[attackerId];
  const attackerPos = attacker?.position;
  const target = units[targetId];
  const targetPos = target?.position;
  if (
    !attackerPos ||
    !targetPos ||
    weaponAttackDistance(attacker, target) !== 0
  ) {
    return null;
  }
  // A legacy same-hex rejection closes the whole declaration. Validate
  // every recorded slot before any hit roll or ammunition expenditure.
  if (
    attacker.side !== target.side &&
    weapons.length > 0 &&
    weapons.every((weapon) => {
      const id = weapon.weaponId ?? weapon.id;
      const live = roster?.find(
        (candidate) => (candidate.id ?? candidate.weaponId) === id,
      );
      if (roster && !live) return false;
      return canFireInSameHex(attacker, {
        ...weapon,
        ...live,
        location:
          live?.location ??
          (id && attacker.weaponLocationById?.[id]) ??
          weapon.location,
      });
    })
  )
    return null;
  return appendEvent(
    session,
    createAttackInvalidEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      attackerId,
      targetId,
      'SameHex',
      undefined,
      zeroRangeAttackDetails(attackerPos, targetPos),
    ),
  );
}

function invalidTargetDetails(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined,
  targetId: string,
): string | null {
  if (!target) return `Target '${targetId}' does not exist`;
  if (target.destroyed) return `Target '${targetId}' is destroyed`;
  if (target.hasRetreated) return `Target '${targetId}' has retreated`;
  if (target.hasEjected) return `Target '${targetId}' has ejected`;
  // A strafing run hits friends in its hexes too (FiringDisplay.java:1494).
  if (target.side === attacker.side && !isStrafing(attacker)) {
    return `Target '${targetId}' is on the same side as attacker`;
  }
  return null;
}

export function invalidateInvalidTargetAttack(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  weaponIds: readonly string[],
): IGameSession | null {
  const attacker = session.currentState.units[attackerId];
  if (!attacker) return null;

  const details = invalidTargetDetails(
    attacker,
    session.currentState.units[targetId],
    targetId,
  );
  if (!details) return null;

  const eventWeaponIds = weaponIds.length > 0 ? weaponIds : [undefined];
  return eventWeaponIds.reduce(
    (currentSession, weaponId) =>
      appendEvent(
        currentSession,
        createAttackInvalidEvent(
          currentSession.id,
          currentSession.events.length,
          currentSession.currentState.turn,
          attackerId,
          targetId,
          'InvalidTarget',
          weaponId,
          details,
        ),
      ),
    session,
  );
}

/**
 * Audit B-2 (W1.2): canonical details strings for attacker-state attack
 * rejections. Exported so the tactical-map projection
 * (`deriveAttackInvalidState`) surfaces byte-identical reason details to the
 * engine's AttackInvalid events — the agreement tests compare them directly.
 */
export function evadingAttackerAttackDetails(attackerId: string): string {
  return `Attacker '${attackerId}' is evading and cannot fire ranged weapons`;
}

export function sprintingAttackerAttackDetails(attackerId: string): string {
  return `Attacker '${attackerId}' sprinted and cannot fire ranged weapons`;
}

export function invalidateEvadingAttackerAttack(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  weaponIds: readonly string[],
): IGameSession | null {
  const attacker = session.currentState.units[attackerId];
  if (!attacker?.isEvading) return null;

  const details = evadingAttackerAttackDetails(attackerId);
  const eventWeaponIds = weaponIds.length > 0 ? weaponIds : [undefined];
  return eventWeaponIds.reduce(
    (currentSession, weaponId) =>
      appendEvent(
        currentSession,
        createAttackInvalidEvent(
          currentSession.id,
          currentSession.events.length,
          currentSession.currentState.turn,
          attackerId,
          targetId,
          'AttackerEvading',
          weaponId,
          details,
        ),
      ),
    session,
  );
}

export function invalidateChargingAttackerAttack(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  weaponIds: readonly string[],
): IGameSession | null {
  const attacker = session.currentState.units[attackerId];
  if (!attacker?.madeMovementAttackThisTurn) return null;

  const details = chargingAttackerAttackDetails(attackerId);
  const eventWeaponIds = weaponIds.length > 0 ? weaponIds : [undefined];
  return eventWeaponIds.reduce(
    (currentSession, weaponId) =>
      appendAttackInvalid(
        currentSession,
        attackerId,
        targetId,
        'AttackerCharging',
        details,
        weaponId,
      ),
    session,
  );
}

export function invalidateSprintingAttackerAttack(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  weaponIds: readonly string[],
): IGameSession | null {
  const attacker = session.currentState.units[attackerId];
  if (attacker?.sprintedThisTurn !== true) return null;

  const details = sprintingAttackerAttackDetails(attackerId);
  const eventWeaponIds = weaponIds.length > 0 ? weaponIds : [undefined];
  return eventWeaponIds.reduce(
    (currentSession, weaponId) =>
      appendEvent(
        currentSession,
        createAttackInvalidEvent(
          currentSession.id,
          currentSession.events.length,
          currentSession.currentState.turn,
          attackerId,
          targetId,
          'AttackerSprinted',
          weaponId,
          details,
        ),
      ),
    session,
  );
}
