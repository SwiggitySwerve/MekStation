import type { IGameState } from '@/types/gameplay';

import { assignRunnerAMS } from '../phases/weaponAttackAMS';
import { resolveDeclaredWeaponShot } from '../phases/weaponAttackShots';
import { declareWeaponAttacksForUnit } from '../phases/weaponAttackUnit';

/** One unit's whole fire, declared and resolved on its own. */
export function runWeaponAttackForUnit(
  options: Parameters<typeof declareWeaponAttacksForUnit>[0],
): IGameState {
  const { state, shots } = declareWeaponAttacksForUnit(options);
  return assignRunnerAMS(state, shots).reduce(resolveDeclaredWeaponShot, state);
}
