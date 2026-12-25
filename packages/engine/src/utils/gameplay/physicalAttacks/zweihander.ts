import type { CombatLocation } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackResult,
  PhysicalAttackLimb,
} from './types';

import { isTwoHandedZweihanderAttack } from './damage';

/**
 * The attacker's own locations that roll for criticals after a two-handed
 * swing, hit or miss: both arms for a punch, else the arm holding the weapon
 * (TWGameManager.java:12322-12335, 12469-12494, 14517-14529). Each takes a
 * normal roll on the critical table (TWGameManager.java:22760-22762). None for
 * a swing that was refused or made with one hand.
 */
export function zweihanderCriticalLocations(
  input: IPhysicalAttackInput,
  result: Pick<IPhysicalAttackResult, 'restrictionReasonCode'>,
  limb: PhysicalAttackLimb | undefined,
): readonly CombatLocation[] {
  if (
    result.restrictionReasonCode !== undefined ||
    !isTwoHandedZweihanderAttack(input)
  ) {
    return [];
  }
  // A punch, and a club held in both hands, have no one arm.
  if (input.attackType === 'punch' || input.attackType === 'club') {
    return ['right_arm', 'left_arm'];
  }
  return limb === 'leftArm' ? ['left_arm'] : ['right_arm'];
}
