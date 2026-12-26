import {
  isAlreadyTwisted,
  normalizeFacing,
} from '@/utils/gameplay/gameSessionTorsoTwist';

import type { IAttackEvent } from './AIPlayerEvents';
import type { IAIUnitState } from './types';

/** How a plan turns the unit before it fires. */
export type ITurnPlan = Pick<
  IAttackEvent['payload'],
  'flipArms' | 'frontTurretFacing' | 'secondaryFacing' | 'turnMounts'
>;

/** A retreating unit keeps its torso forward; a turret still covers the rear. */
export function holdsTorso(attacker: IAIUnitState): boolean {
  return (
    attacker.isRetreating === true && attacker.combatStateKind !== 'vehicle'
  );
}

/** The turns that make `aimed` out of `attacker`. */
export function turnPlanOf(
  attacker: IAIUnitState,
  aimed: IAIUnitState,
): ITurnPlan {
  return {
    ...(aimed.secondaryFacing !== attacker.secondaryFacing
      ? { secondaryFacing: aimed.secondaryFacing }
      : {}),
    ...(aimed.frontTurretFacing !== attacker.frontTurretFacing
      ? { frontTurretFacing: aimed.frontTurretFacing }
      : {}),
    ...(aimed.armsFlipped && !attacker.armsFlipped ? { flipArms: true } : {}),
    ...(aimed.turnedMounts
      ? {
          turnMounts: aimed.turnedMounts.map(({ weaponId, on }) => ({
            weaponId,
            on,
          })),
        }
      : {}),
  };
}

/** `attacker` after the turns of its plan. */
export function turnedAsPlanned(
  attacker: IAIUnitState,
  plan: ITurnPlan,
): IAIUnitState {
  const { flipArms, frontTurretFacing, secondaryFacing, turnMounts } = plan;
  const mounts = attacker.mountTurns?.filter(({ on, weaponId }) =>
    turnMounts?.some((turn) => turn.weaponId === weaponId && turn.on === on),
  );
  return {
    ...attacker,
    ...(secondaryFacing === undefined ? {} : { secondaryFacing }),
    ...(frontTurretFacing === undefined ? {} : { frontTurretFacing }),
    ...(flipArms ? { armsFlipped: true } : {}),
    ...(mounts?.length
      ? {
          mountFacings: Object.assign(
            { ...attacker.mountFacings },
            ...mounts.map(({ facings }) => facings),
          ),
        }
      : {}),
  };
}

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
