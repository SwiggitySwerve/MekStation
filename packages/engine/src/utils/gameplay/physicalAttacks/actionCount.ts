import type {
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

import type { CriticalSlotManifest } from '../criticalHitResolution';
import type { PhysicalAttackLimb, PhysicalAttackType } from './types';

import { carriedWeaponLimb, isPhysicalWeaponAttack } from './carriedWeapons';

export const BASE_ALLOWED_PHYSICAL_ATTACKS = 1;
const MELEE_MASTER_ALLOWED_PHYSICAL_ATTACKS = 2;

export function getAllowedPhysicalAttackCount(
  abilities: readonly string[] = [],
): number {
  return hasSPA(abilities, 'melee_master')
    ? MELEE_MASTER_ALLOWED_PHYSICAL_ATTACKS
    : BASE_ALLOWED_PHYSICAL_ATTACKS;
}

export function physicalAttackDeclarationsForTurn(
  events: readonly IGameEvent[],
  turn: number,
  attackerId: string,
): readonly IPhysicalAttackDeclaredPayload[] {
  return events.flatMap((event) => {
    if (event.type !== GameEventType.PhysicalAttackDeclared) return [];
    if (event.turn !== turn) return [];

    const payload = event.payload as IPhysicalAttackDeclaredPayload;
    return payload.attackerId === attackerId ? [payload] : [];
  });
}

export function physicalAttackLimbsUsedThisTurn(
  events: readonly IGameEvent[],
  turn: number,
  attackerId: string,
): readonly PhysicalAttackLimb[] {
  return physicalAttackDeclarationsForTurn(events, turn, attackerId).flatMap(
    (payload) => (payload.limb ? [payload.limb] : []),
  );
}

/**
 * Whether the unit's melee is used up for the turn: its attacks are at the
 * limit, or one of them picked up a club, which is all of its melee
 * (TWRulesGame.java:73, a unit finding a club acts no more). A punch with each
 * arm is one attack (PunchAttackAction.java, BOTH).
 */
export function physicalAttacksSpent(
  declared: readonly Pick<
    IPhysicalAttackDeclaredPayload,
    'attackType' | 'limb'
  >[],
  limit: number,
): boolean {
  const bothArms = (['leftArm', 'rightArm'] as const).every((arm) =>
    declared.some(
      ({ attackType, limb }) => attackType === 'punch' && limb === arm,
    ),
  );
  return (
    declared.length - (bothArms ? 1 : 0) >= limit ||
    declared.some(({ attackType }) => attackType === 'find-club')
  );
}

export function physicalAttackLimbForDeclaration(
  attackType: PhysicalAttackType,
  options: {
    readonly limb?: PhysicalAttackLimb;
    readonly arm?: 'left' | 'right';
    readonly manifest?: CriticalSlotManifest;
  } = {},
): PhysicalAttackLimb | undefined {
  if (options.limb) return options.limb;

  // A weapon order that names no arm swings the one that holds the weapon.
  if (isPhysicalWeaponAttack(attackType)) {
    if (options.arm) return options.arm === 'left' ? 'leftArm' : 'rightArm';
    return carriedWeaponLimb(options.manifest, attackType);
  }

  if (attackType === 'punch' || attackType === 'brush-off') {
    return options.arm === 'left' ? 'leftArm' : 'rightArm';
  }

  if (attackType === 'kick' || attackType === 'jump-jet-attack') {
    return 'rightLeg';
  }

  return undefined;
}
