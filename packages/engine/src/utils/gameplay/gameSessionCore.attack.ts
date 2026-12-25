import type { IGameSession, IGameUnit } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { spheroidGunBlockedReason } from './aerospace/spheroidGuns';
import { amsAsWeaponBlockedReason } from './amsEligibility';
import { artilleryAsGunBlockedReason } from './artillery/artilleryWeapons';
import {
  declaredAttacksForTurn,
  evaluateAttackDeclaration,
  declaredWeaponIdsForTurn,
  getLiveWeaponLegality,
  indirectTrajectoryBlockedReason,
  weaponTargetBlockedReason,
} from './attackLegality';
import { sessionAttackLineOfSight } from './combatProjection.los';
import {
  assertActiveUnit,
  isActivationComplete,
} from './gameSessionActivation';
import {
  appendAttackInvalid,
  invalidateChargingAttackerAttack,
  invalidateEvadingAttackerAttack,
  invalidateInvalidTargetAttack,
  invalidateSameHexAttack,
  invalidateSprintingAttackerAttack,
} from './gameSessionAttackResolutionValidation';
import {
  type DeclareAttack,
  type IAttackParticipants,
  type IDeclareAttackContext,
} from './gameSessionCore.attack.types';
import {
  appendIndirectFireEvents,
  createDeclaredAttackEvent,
} from './gameSessionCore.attackEvents';
import { buildDeclaredAttackToHit } from './gameSessionCore.attackToHit';
import { appendEvent } from './gameSessionEvents';
import { isProtoMechSensorUnit } from './protomech/sensorRestrictions';
import {
  bestRangeBracket,
  getWeaponRangeBracket,
  weaponRangeProfile,
} from './range';
import { recordedSessionGrid } from './sessionTerrain';
import { taserSplitFireReason } from './tasers';
import { isDropShipUnit } from './unitFootprint';
import { sessionCombatState } from './unitRosterTypes';
import { volleyFireBlockedReason } from './volleyFire';
import { weaponAttackDistance } from './weaponAttackDistance';
import { weaponsAtAttackRange } from './weaponAttackRange';

function assertWeaponAttackPhase(session: IGameSession): void {
  if (session.currentState.phase !== GamePhase.WeaponAttack) {
    throw new Error('Not in weapon attack phase');
  }
}

function getAttacker(session: IGameSession, attackerId: string): IGameUnit {
  const attacker = session.units.find((unit) => unit.id === attackerId);
  if (!attacker) {
    throw new Error(`Attacker ${attackerId} not found in units`);
  }
  return attacker;
}

function invalidateAttackDeclaration(
  context: IDeclareAttackContext,
  weaponIds: readonly string[],
): IGameSession | undefined {
  return (
    invalidateInvalidTargetAttack(
      context.session,
      context.attackerId,
      context.targetId,
      weaponIds,
    ) ??
    invalidateEvadingAttackerAttack(
      context.session,
      context.attackerId,
      context.targetId,
      weaponIds,
    ) ??
    invalidateChargingAttackerAttack(
      context.session,
      context.attackerId,
      context.targetId,
      weaponIds,
    ) ??
    invalidateSprintingAttackerAttack(
      context.session,
      context.attackerId,
      context.targetId,
      weaponIds,
    ) ??
    undefined
  );
}

function getAttackParticipants(
  context: IDeclareAttackContext,
): IAttackParticipants | IGameSession {
  const { session, attackerId, targetId } = context;
  const { units } = sessionCombatState(session);
  const attackerUnit = units[attackerId];
  if (!attackerUnit) throw new Error(`Attacker unit ${attackerId} not found`);
  if (isActivationComplete(attackerUnit)) return context.session;
  const weaponIds = context.weapons.map((weapon) => weapon.weaponId);
  const invalidSession = invalidateAttackDeclaration(context, weaponIds);
  if (invalidSession) return invalidSession;

  const targetUnit = units[targetId];
  if (!targetUnit) throw new Error(`Target unit ${targetId} not found`);
  const invalid = evaluateAttackDeclaration({
    session,
    volleyTargetIds: context.volleyTargetIds,
    attackerId,
    targetId,
    weaponIds,
    attackerUnit,
    targetUnit,
  });
  if (invalid) {
    return appendAttackInvalid(
      session,
      attackerId,
      targetId,
      invalid.reason,
      invalid.details,
      invalid.weaponId,
    );
  }
  // The raw API receives an already selected batch. Refuse it intact if a
  // mount became unusable after selection, instead of committing part of it.
  const proneFire = {
    optionalRules: session.config.optionalRules,
    declaredWeaponIds: [
      ...declaredWeaponIdsForTurn(session, attackerId),
      ...weaponIds,
    ],
    roster: context.attackerRoster ?? context.weapons,
  };
  for (const weapon of context.weapons) {
    const amsReason =
      amsAsWeaponBlockedReason(weapon.weaponId, weapon.weaponName) ??
      artilleryAsGunBlockedReason(weapon.weaponId, weapon.weaponName);
    if (amsReason)
      return appendAttackInvalid(
        session,
        attackerId,
        targetId,
        'InvalidTarget',
        amsReason,
        weapon.weaponId,
      );
    const prone =
      volleyFireBlockedReason(attackerUnit, weapon, proneFire) ??
      taserSplitFireReason(
        [...declaredAttacksForTurn(session, attackerId)],
        targetId,
        weapon,
      ) ??
      spheroidGunBlockedReason(attackerUnit, targetUnit, weapon);
    if (prone)
      return appendAttackInvalid(
        session,
        attackerId,
        targetId,
        'InvalidTarget',
        prone,
        weapon.weaponId,
      );
    const live = getLiveWeaponLegality(weapon, attackerUnit, {
      roster: context.attackerRoster,
    });
    if (!live.legal)
      return appendAttackInvalid(
        session,
        attackerId,
        targetId,
        live.reason,
        live.details,
        live.weaponId,
      );
  }
  return {
    attacker: getAttacker(session, attackerId),
    attackerUnit,
    targetUnit,
  };
}

export const declareAttack: DeclareAttack = (...args) => {
  const [
    session,
    attackerId,
    targetId,
    weapons,
    range,
    rangeBracket,
    indirectFireResolution,
    targetHex,
    targetPartialCover = false,
    interveningTerrainEffects = [],
    targetTerrainModifier = null,
    selectedAMSWeaponIds,
    selectedAMSWeaponMounts,
    attackerRoster,
    grid,
    volleyTargetIds,
  ] = args;
  let context: IDeclareAttackContext = {
    grid,
    session,
    attackerId,
    targetId,
    weapons,
    range,
    rangeBracket,
    indirectFireResolution,
    targetHex,
    targetPartialCover,
    interveningTerrainEffects,
    targetTerrainModifier,
    selectedAMSWeaponIds,
    selectedAMSWeaponMounts,
    attackerRoster,
    volleyTargetIds,
  };

  assertWeaponAttackPhase(session);
  assertActiveUnit(session, attackerId);
  const participantsOrInvalidSession = getAttackParticipants(context);
  if ('events' in participantsOrInvalidSession)
    return participantsOrInvalidSession;

  const { attackerUnit, targetUnit } = participantsOrInvalidSession;
  if (
    (isProtoMechSensorUnit(attackerUnit) ||
      isDropShipUnit(attackerUnit) ||
      isDropShipUnit(targetUnit)) &&
    weapons.length
  ) {
    // Raw callers can supply a volley-wide bracket. Establish the actual
    // direct distance before any per-mount C3 improvement or sensor check.
    const position = targetHex ?? targetUnit.position;
    const distance = weaponAttackDistance(attackerUnit, targetUnit, position);
    if (distance === 0) {
      const invalid = invalidateSameHexAttack(
        session,
        attackerId,
        targetId,
        weapons,
        attackerRoster,
      );
      if (invalid) return invalid;
    }
    const { weaponsInRange, rangeBlockedReason } = weaponsAtAttackRange(
      session,
      attackerUnit,
      targetId,
      position,
      grid,
      distance,
      weapons,
      indirectFireResolution?.permitted && indirectFireResolution.isIndirect,
    );
    if (!weaponsInRange.length)
      return appendAttackInvalid(
        session,
        attackerId,
        targetId,
        'OutOfRange',
        rangeBlockedReason ?? 'Target is outside the selected weapons’ range',
        itemAt(weapons, 0).weaponId,
      );
    context = {
      ...context,
      weapons: weaponsInRange,
      range: distance,
      rangeBracket: bestRangeBracket(
        weaponsInRange.map((weapon) =>
          getWeaponRangeBracket(distance, weaponRangeProfile(weapon)),
        ),
      ),
    };
  }
  // The low-level declaration is also a public entry point. A supplied
  // trajectory must agree with the live or recorded board before appending.
  if (
    context.weapons.some(
      (weapon) =>
        weapon.mode === 'Indirect' ||
        weaponTargetBlockedReason(targetUnit, weapon) !== undefined,
    )
  ) {
    const board = grid ?? recordedSessionGrid(session);
    const directLos =
      board &&
      sessionAttackLineOfSight(
        session,
        board,
        attackerId,
        targetId,
        targetHex ?? targetUnit.position,
      );
    for (const weapon of context.weapons) {
      const details = indirectTrajectoryBlockedReason(
        attackerUnit,
        targetUnit,
        weapon,
        directLos?.hasLOS,
      );
      if (details)
        return appendAttackInvalid(
          session,
          attackerId,
          targetId,
          'InvalidTarget',
          details,
          weapon.weaponId,
        );
    }
  }
  const toHit = buildDeclaredAttackToHit(context, participantsOrInvalidSession);
  const event = createDeclaredAttackEvent(context, toHit);
  const updatedSession = appendEvent(session, event);

  return appendIndirectFireEvents(
    updatedSession,
    context,
    participantsOrInvalidSession,
    toHit.indirectFireResolution,
  );
};
