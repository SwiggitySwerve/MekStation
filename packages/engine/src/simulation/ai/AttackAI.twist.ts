import {
  isAlreadyTwisted,
  normalizeFacing,
} from '@/utils/gameplay/gameSessionTorsoTwist';

import type { IAIUnitState } from './types';

/**
 * `attacker` with its torso turned to the facing where `volleyDamage` is
 * highest. The unit itself comes back when no turn does better, or when its
 * torso cannot turn or has already turned this turn.
 */
export function turnTorsoToBestVolley(
  attacker: IAIUnitState,
  volleyDamage: (turned: IAIUnitState) => number,
): IAIUnitState {
  const range = attacker.torsoTwistRange ?? 0;
  if (range === 0 || isAlreadyTwisted(attacker)) return attacker;

  let best = attacker;
  let most = volleyDamage(attacker);
  for (let hexsides = 1; hexsides <= range; hexsides++) {
    for (const turn of [hexsides, -hexsides]) {
      const turned = {
        ...attacker,
        secondaryFacing: normalizeFacing(attacker.facing + turn),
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
