import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import type { IPhysicalAttackChoice, IPhysicalAttackOrder } from './IAIPlayer';
import type { IAIUnitState } from './types';

/** The limbs a kick or a punch can use, in the order they are tried. */
const LIMBS: Partial<
  Record<PhysicalAttackType, readonly PhysicalAttackLimb[]>
> = {
  kick: ['rightLeg', 'leftLeg'],
  punch: ['rightArm', 'leftArm'],
};

/** Nothing above 12 can be rolled, and a missed kick can make the unit fall. */
const HIGHEST_ROLL = 12;

/** `best`, then whichever of a kick and a punch it is not. */
export function kickAndPunch(
  best: PhysicalAttackType,
): readonly PhysicalAttackType[] {
  return [
    best,
    ...(['kick', 'punch'] as const).filter((attackType) => attackType !== best),
  ];
}

/**
 * The first attack type that the rules accept, on `preferred` before any
 * other target, with the limb that hits most easily. Without `toHitFor` the
 * first type on the preferred target is taken as it is.
 */
export function firstLegalAttack(
  preferred: IAIUnitState,
  targets: readonly IAIUnitState[],
  attackTypes: readonly PhysicalAttackType[],
  toHitFor: IPhysicalAttackChoice['toHitFor'],
): (IPhysicalAttackOrder & { readonly target: IAIUnitState }) | null {
  if (!toHitFor) return { target: preferred, attackType: attackTypes[0] };

  for (const target of [
    preferred,
    ...targets.filter((other) => other !== preferred),
  ]) {
    for (const attackType of attackTypes) {
      let easiest = HIGHEST_ROLL + 1;
      let order: IPhysicalAttackOrder | undefined;
      for (const limb of LIMBS[attackType] ?? [undefined]) {
        const candidate = { attackType, ...(limb ? { limb } : {}) };
        const toHit = toHitFor(target.unitId, candidate);
        if (toHit !== null && toHit < easiest) {
          easiest = toHit;
          order = candidate;
        }
      }
      if (order) return { ...order, target };
    }
  }
  return null;
}
