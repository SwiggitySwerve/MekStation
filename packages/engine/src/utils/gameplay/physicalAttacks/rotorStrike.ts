/**
 * Which melee blows take a VTOL's rotor off when they hit it: a punch, a kick,
 * a swung weapon and a death from above, not a charge (TWGameManager.java:
 * 12568-12575, 12861-12868, 14595-14603, 17154-17161).
 */
import type { PhysicalAttackType } from './types';

import { isPhysicalWeaponAttack } from './carriedWeapons';

export function destroysVtolRotor(attackType: PhysicalAttackType): boolean {
  return (
    attackType === 'punch' ||
    attackType === 'kick' ||
    attackType === 'dfa' ||
    isPhysicalWeaponAttack(attackType)
  );
}
