import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameSession,
  IWeaponAttackData,
} from '@/types/gameplay';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import type {
  IAttackParticipants,
  IDeclareAttackContext,
  IDeclaredAttackToHit,
} from './gameSessionCore.attack.types';

import { isStrafing } from './aerospace/strafing';
import { selectIndirectVolleyWeaponIds } from './attackResolutionLifecycle';
import {
  createAttackDeclaredEvent,
  createIndirectFireForwardObserverEvent,
  createIndirectFireNarcOverrideEvent,
  createIndirectFireSpotterSelectedEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionEvents';

function weaponAttackData(
  context: IDeclareAttackContext,
  toHit: IDeclaredAttackToHit,
): IWeaponAttackData[] {
  const sandblaster =
    context.session.currentState.units[context.attackerId]
      ?.designatedClusterWeaponType;
  return context.weapons.map((weapon, index) => ({
    weaponId: weapon.weaponId,
    weaponName: weapon.weaponName,
    damage: weapon.damage,
    heat: weapon.heat,
    ...(sandblaster
      ? { shortRange: weapon.shortRange, mediumRange: weapon.mediumRange }
      : {}),
    ...(weapon.attackValues ? { attackValues: weapon.attackValues } : {}),
    ...(weapon.guidance ? { guidance: weapon.guidance } : {}),
    ...(weapon.mode && weapon.mode !== 'Direct' ? { mode: weapon.mode } : {}),
    ...(weapon.aimedLocation ? { aimedLocation: weapon.aimedLocation } : {}),
    ...(weapon.calledShotDirection
      ? { calledShotDirection: weapon.calledShotDirection }
      : {}),
    ...(weapon.onlyLegs ? { onlyLegs: true as const } : {}),
    ...(weapon.nemesisShots ? { nemesisShots: weapon.nemesisShots } : {}),
    ...toHit.weaponToHits?.[index],
  }));
}

function selectedAmsPayload(
  context: IDeclareAttackContext,
): Partial<IAttackDeclaredPayload> {
  return {
    ...(context.selectedAMSWeaponIds !== undefined
      ? { selectedAMSWeaponIds: context.selectedAMSWeaponIds }
      : {}),
    ...(context.selectedAMSWeaponMounts !== undefined
      ? { selectedAMSWeaponMounts: context.selectedAMSWeaponMounts }
      : {}),
  };
}

export function createDeclaredAttackEvent(
  context: IDeclareAttackContext,
  toHit: IDeclaredAttackToHit,
): IGameEvent {
  const weaponIds = context.weapons.map((weapon) => weapon.weaponId);
  const sequence = context.session.events.length;
  const { turn } = context.session.currentState;
  const declared = createAttackDeclaredEvent(
    context.session.id,
    sequence,
    turn,
    context.attackerId,
    context.targetId,
    weaponIds,
    toHit.finalToHit,
    toHit.modifiers,
    weaponAttackData(context, toHit),
  );

  const baseEvent = isStrafing(
    context.session.currentState.units[context.attackerId],
  )
    ? {
        ...declared,
        payload: {
          ...(declared.payload as IAttackDeclaredPayload),
          strafing: true as const,
        },
      }
    : declared;

  if (
    context.selectedAMSWeaponIds === undefined &&
    context.selectedAMSWeaponMounts === undefined
  ) {
    return baseEvent;
  }

  return {
    ...baseEvent,
    payload: {
      ...(baseEvent.payload as IAttackDeclaredPayload),
      ...selectedAmsPayload(context),
    },
  };
}

function appendNarcIndirectFireEvent(
  session: IGameSession,
  context: IDeclareAttackContext,
  resolution: IIndirectFireResolution,
  weaponId: string,
  targetHex: IHexCoordinate,
): IGameSession {
  const basis = resolution.basis;
  if (basis !== 'narc' && basis !== 'inarc') return session;

  return appendEvent(
    session,
    createIndirectFireNarcOverrideEvent(
      session.id,
      session.events.length,
      context.session.currentState.turn,
      context.attackerId,
      weaponId,
      targetHex,
      basis,
      resolution.toHitPenalty,
    ),
  );
}

function appendSpotterIndirectFireEvents(
  session: IGameSession,
  context: IDeclareAttackContext,
  resolution: IIndirectFireResolution,
  weaponId: string,
  targetHex: IHexCoordinate,
): IGameSession {
  if (!resolution.spotterId) return session;

  let updatedSession = appendEvent(
    session,
    createIndirectFireSpotterSelectedEvent(
      session.id,
      session.events.length,
      context.session.currentState.turn,
      context.attackerId,
      resolution.spotterId,
      weaponId,
      targetHex,
      resolution.toHitPenalty,
      undefined,
      resolution.spotterAttackedThisTurn,
    ),
  );

  if (resolution.forwardObserverApplied) {
    updatedSession = appendEvent(
      updatedSession,
      createIndirectFireForwardObserverEvent(
        updatedSession.id,
        updatedSession.events.length,
        context.session.currentState.turn,
        context.attackerId,
        resolution.spotterId,
        weaponId,
        targetHex,
        resolution.toHitPenalty,
        undefined,
        resolution.spotterAttackedThisTurn,
      ),
    );
  }

  return updatedSession;
}

export function appendIndirectFireEvents(
  session: IGameSession,
  context: IDeclareAttackContext,
  participants: IAttackParticipants,
  resolution: IIndirectFireResolution | undefined,
): IGameSession {
  if (!resolution?.permitted || !resolution.isIndirect) {
    return session;
  }

  const indirectWeaponIds = selectIndirectVolleyWeaponIds(context.weapons);
  if (indirectWeaponIds.length === 0) {
    return session;
  }

  const resolvedTargetHex =
    context.targetHex ?? participants.targetUnit.position;
  let updatedSession = session;
  for (const weaponId of indirectWeaponIds) {
    updatedSession =
      resolution.basis === 'narc' || resolution.basis === 'inarc'
        ? appendNarcIndirectFireEvent(
            updatedSession,
            context,
            resolution,
            weaponId,
            resolvedTargetHex,
          )
        : appendSpotterIndirectFireEvents(
            updatedSession,
            context,
            resolution,
            weaponId,
            resolvedTargetHex,
          );
  }
  return updatedSession;
}
