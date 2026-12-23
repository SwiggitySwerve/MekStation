import {
  calculatePhysicalDamage,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from '@/utils/gameplay/physicalAttacks';

import type { IPhysicalAttackChoice, IPhysicalAttackOrder } from './IAIPlayer';
import type { IAIUnitState } from './types';

/** The limbs each attack can use, in the order they are tried. */
const LIMBS: Partial<
  Record<PhysicalAttackType, readonly PhysicalAttackLimb[]>
> = {
  kick: ['rightLeg', 'leftLeg'],
  punch: ['rightArm', 'leftArm'],
  ...Object.fromEntries(
    SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES.map((attackType) => [
      attackType,
      ['rightArm', 'leftArm', 'leftTorso', 'rightTorso', 'centerTorso'],
    ]),
  ),
};

/** Nothing above 12 can be rolled, and a missed kick can make the unit fall. */
const HIGHEST_ROLL = 12;

/**
 * The attacks to try, in order. An order that is open to only some attacks
 * keeps them; otherwise `best`, then whichever of a kick and a punch it is
 * not, with the held weapons ahead of any that hits no harder.
 */
export function openAttacks(
  best: PhysicalAttackType,
  { attackTypes, weapons = [] }: IPhysicalAttackChoice,
  attackerTonnage: number,
  pilotingSkill: number,
): readonly PhysicalAttackType[] {
  if (attackTypes) return attackTypes;

  const bare = [
    best,
    ...(['kick', 'punch'] as const).filter((attackType) => attackType !== best),
  ];
  if (weapons.length === 0) return bare;

  const damage = (attackType: PhysicalAttackType) =>
    calculatePhysicalDamage({
      attackType,
      attackerTonnage,
      pilotingSkill,
      componentDamage: {
        engineHits: 0,
        gyroHits: 0,
        sensorHits: 0,
        lifeSupport: 0,
        cockpitHit: false,
        actuators: {},
        weaponsDestroyed: [],
        heatSinksDestroyed: 0,
        jumpJetsDestroyed: 0,
      },
    }).targetDamage;
  return [...weapons, ...bare].sort((a, b) => damage(b) - damage(a));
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
