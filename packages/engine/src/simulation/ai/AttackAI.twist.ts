import {
  isAlreadyTwisted,
  normalizeFacing,
} from '@/utils/gameplay/gameSessionTorsoTwist';

import type { IAIUnitState } from './types';

/**
 * `attacker` with its torso or turrets turned to the facings where
 * `volleyDamage` is highest, or with its arms flipped when that does more. The
 * unit itself comes back when nothing does better, or when nothing can turn.
 */
export function turnTorsoToBestVolley(
  attacker: IAIUnitState,
  volleyDamage: (turned: IAIUnitState) => number,
): IAIUnitState {
  const range = attacker.torsoTwistRange ?? 0;
  const turned =
    range === 0 || isAlreadyTwisted(attacker)
      ? attacker
      : bestFacing(attacker, 'secondaryFacing', range, volleyDamage);
  if (attacker.frontTurretMayTurn)
    return bestFacing(turned, 'frontTurretFacing', 3, volleyDamage);
  // A flip and a twist do not go together (`armFlip.ts`).
  if (
    !attacker.armsMayFlip ||
    attacker.armsFlipped ||
    isAlreadyTwisted(attacker)
  )
    return turned;
  const flipped = { ...attacker, armsFlipped: true };
  return volleyDamage(flipped) > volleyDamage(turned) ? flipped : turned;
}

/** The best of the facings up to `range` hexsides either side of the hull. */
function bestFacing(
  attacker: IAIUnitState,
  key: 'secondaryFacing' | 'frontTurretFacing',
  range: number,
  volleyDamage: (turned: IAIUnitState) => number,
): IAIUnitState {
  let best = attacker;
  let most = volleyDamage(attacker);
  for (let hexsides = 1; hexsides <= range; hexsides++) {
    for (const turn of [hexsides, -hexsides]) {
      const turned = {
        ...attacker,
        [key]: normalizeFacing(attacker.facing + turn),
      };
      const damage = volleyDamage(turned);
      if (damage > most) {
        most = damage;
        best = turned;
      }
    }
  }
  return best;
}
