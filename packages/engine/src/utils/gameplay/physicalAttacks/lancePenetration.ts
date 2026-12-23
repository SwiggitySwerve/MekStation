/**
 * A lance that leaves armor where it struck a 'Mech may still pierce it: on
 * 10+ one point reaches the structure, with a glancing blow's -2 on its
 * critical roll (TWGameManager.java:14606-14625). Hardened and ferro-lamellor
 * armor cannot be pierced (TWRulesArmor.java:99).
 */
import type { CombatLocation } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';
import type { PhysicalAttackType } from './types';

import { specialArmorFor } from '../damage/specialArmor';

export const LANCE_PIERCE_DAMAGE = 1;
export const LANCE_PIERCE_CRITICAL_MODIFIER = -2;
const LANCE_PIERCE_TARGET = 10;

export function rollLancePierce(
  attackType: PhysicalAttackType,
  target: {
    readonly destroyed?: boolean;
    readonly armor: Readonly<Record<string, number>>;
    readonly armorTypeByLocation?: Readonly<Record<string, string>>;
  },
  location: CombatLocation,
  d6Roller: D6Roller,
): boolean {
  if (attackType !== 'lance' || target.destroyed) return false;
  const front = location.replace(/_rear$/, '') as CombatLocation;
  if (
    (target.armor[location] ?? 0) <= 0 ||
    specialArmorFor(target.armorTypeByLocation?.[front]) !== undefined
  ) {
    return false;
  }
  return d6Roller() + d6Roller() >= LANCE_PIERCE_TARGET;
}
