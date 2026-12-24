import {
  isAlreadyTwisted,
  normalizeFacing,
} from '@/utils/gameplay/gameSessionTorsoTwist';

import type { IAIUnitState } from './types';

/**
 * `attacker` with its torso, turrets, arms and directional mounts turned to
 * where `volleyDamage` is highest. The unit itself comes back when nothing does
 * better, or when nothing can turn.
 */
export function turnToBestVolley(
  attacker: IAIUnitState,
  volleyDamage: (turned: IAIUnitState) => number,
): IAIUnitState {
  let best = turnTorsoToBestVolley(attacker, volleyDamage);
  if (!attacker.mountTurns) return best;
  let most = volleyDamage(best);
  for (const mountTurn of attacker.mountTurns) {
    const turned = {
      ...best,
      mountFacings: { ...best.mountFacings, ...mountTurn.facings },
      turnedMounts: [
        ...(best.turnedMounts ?? []).filter(
          ({ location }) => location !== mountTurn.location,
        ),
        mountTurn,
      ],
    };
    const damage = volleyDamage(turned);
    if (damage > most) {
      most = damage;
      best = turned;
    }
  }
  return best;
}

/** The torso, turrets or arms alone; arms flip only when that does more. */
function turnTorsoToBestVolley(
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
