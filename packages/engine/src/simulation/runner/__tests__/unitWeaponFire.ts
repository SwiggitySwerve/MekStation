import type { IGameState } from '@/types/gameplay';

import { resolveDeclaredWeaponShot } from '../phases/weaponAttackShots';
import { declareWeaponAttacksForUnit } from '../phases/weaponAttackUnit';

/** One unit's whole fire, declared and resolved on its own. */
export function runWeaponAttackForUnit(
  options: Parameters<typeof declareWeaponAttacksForUnit>[0],
): IGameState {
  const { state, shots } = declareWeaponAttacksForUnit(options);
  return shots.reduce(resolveDeclaredWeaponShot, state);
}
