import {
  GamePhase,
  type IGameSession,
  type IHexGrid,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import type { IPhysicalAttackContext } from './gameSessionPhysicalHelpers';

import { swarmHostId } from './battlearmor/swarm';
import { createPhysicalAttackResolvedEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import {
  resolveRuntimePhysicalWeaponUsage,
  resolveWeaponsFiredForPhysicalAttack,
  type IRuntimePhysicalWeaponUsage,
} from './gameSessionPhysicalWeaponUsage';
import {
  isTargetDirectlyAhead,
  type JumpJetAttackSelectedLeg,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
} from './physicalAttacks';

export function weaponsFiredFromArmForAttack(
  attackerState: IGameSession['currentState']['units'][string],
  attackType: PhysicalAttackType,
  context: IPhysicalAttackContext,
  options: {
    readonly limb?: PhysicalAttackLimb;
    readonly twoHandedZweihander?: boolean;
    readonly usage?: IRuntimePhysicalWeaponUsage;
  } = {},
): readonly string[] | undefined {
  const usage =
    options.usage ??
    resolveRuntimePhysicalWeaponUsage({
      unit: attackerState,
      weaponLocationById: context.weaponLocationById,
    });

  return resolveWeaponsFiredForPhysicalAttack(usage, {
    attackType,
    arm: context.arm,
    limb: options.limb ?? context.limb,
    twoHandedZweihander:
      options.twoHandedZweihander ?? context.twoHandedZweihander,
    explicitWeaponsFiredFromArm: context.weaponsFiredFromArm,
  });
}

export function jumpJetAttackSelectedLegForLimb(
  limb: IPhysicalAttackDeclaredPayload['limb'] | undefined,
  context: IPhysicalAttackContext,
): JumpJetAttackSelectedLeg | undefined {
  if (context.jumpJetAttackSelectedLeg) return context.jumpJetAttackSelectedLeg;
  if (limb === 'leftLeg') return 'left';
  if (limb === 'rightLeg') return 'right';
  return undefined;
}

export function legWeaponFiredThisTurn(
  attackerState: IGameSession['currentState']['units'][string],
  context: IPhysicalAttackContext,
  leg: 'left' | 'right',
  usage?: IRuntimePhysicalWeaponUsage,
): boolean | undefined {
  const explicit =
    leg === 'left'
      ? context.leftLegWeaponFiredThisTurn
      : context.rightLegWeaponFiredThisTurn;
  if (explicit !== undefined) return explicit;
  const resolvedUsage =
    usage ??
    resolveRuntimePhysicalWeaponUsage({
      unit: attackerState,
      weaponLocationById: context.weaponLocationById,
    });
  return leg === 'left'
    ? resolvedUsage.leftLegWeaponFiredThisTurn
    : resolvedUsage.rightLegWeaponFiredThisTurn;
}

export function isTargetDirectlyBehindFeet(
  attacker: IGameSession['currentState']['units'][string],
  target: IGameSession['currentState']['units'][string],
): boolean {
  const oppositeFacing = ((attacker.facing + 3) % 6) as typeof attacker.facing;
  return isTargetDirectlyAhead(
    attacker.position,
    oppositeFacing,
    target.position,
  );
}

export function terrainAtPosition(
  grid: IHexGrid | undefined,
  position: IGameSession['currentState']['units'][string]['position'],
): string | undefined {
  if (!grid) return undefined;
  return grid.hexes.get(`${position.q},${position.r}`)?.terrain;
}

function canonicalBrushOffTargetUnitType(unitType: string | undefined): string {
  return unitType?.toLowerCase().replace(/[^a-z0-9]/g, '') ?? '';
}

export function targetIsSwarmingInfantryOnAttacker(
  attackerId: string,
  target: IGameSession['currentState']['units'][string] | undefined,
): boolean | undefined {
  if (!target?.isSwarming) return undefined;
  const targetType = canonicalBrushOffTargetUnitType(target.unitType);
  if (
    targetType !== 'infantry' &&
    targetType !== 'battlearmor' &&
    target.combatState?.kind !== 'squad'
  ) {
    return false;
  }

  const hostId = swarmHostId(target);
  return hostId === undefined || hostId === attackerId;
}

/** Why a declared attack finds its target gone, if it does. */
export function departedTargetReason(
  target: IGameSession['currentState']['units'][string],
): string | undefined {
  if (target.destroyed) return 'TargetDestroyed';
  if (target.hasRetreated) return 'TargetRetreated';
  if (target.hasEjected) return 'TargetEjected';
  return undefined;
}

export function appendInvalidPhysicalResolution(
  session: IGameSession,
  turn: number,
  payload: IPhysicalAttackDeclaredPayload,
  reason: string,
): IGameSession {
  return appendEvent(
    session,
    createPhysicalAttackResolvedEvent(
      session.id,
      session.events.length,
      turn,
      payload.attackerId,
      payload.targetId,
      payload.attackType,
      0,
      Infinity,
      false,
      undefined,
      reason,
    ),
  );
}

export function targetHasINarcPods(
  target: IGameSession['currentState']['units'][string] | undefined,
): boolean {
  return (target?.iNarcPods?.length ?? 0) > 0;
}

export function selectedINarcPodForBrushOff(
  attackType: PhysicalAttackType | string,
  context: IPhysicalAttackContext,
  target: IGameSession['currentState']['units'][string] | undefined,
): IPhysicalAttackDeclaredPayload['selectedINarcPod'] | undefined {
  if (attackType !== 'brush-off') return undefined;
  return context.selectedINarcPod ?? target?.iNarcPods?.[0];
}

/** The phase of a melee order given in the weapon phase; undefined in any other. */
export function weaponPhase(
  session: IGameSession,
): GamePhase.WeaponAttack | undefined {
  return session.currentState.phase === GamePhase.WeaponAttack
    ? GamePhase.WeaponAttack
    : undefined;
}
