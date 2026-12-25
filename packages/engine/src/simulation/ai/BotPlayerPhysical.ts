import {
  calculatePhysicalDamage,
  type IPhysicalAttackInput,
  isZweihanderPhysicalAttackType,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from '@/utils/gameplay/physicalAttacks';
import { isMovementAttack } from '@/utils/gameplay/physicalAttacks/chargeAndFire';
import { netPhysicalDamage } from '@/utils/gameplay/physicalAttacks/physicalDamage';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { getProbability } from '@/utils/gameplay/toHit';
import { itemAt } from '@/utils/indexed';

import type { IPhysicalAttackChoice, IPhysicalAttackOrder } from './IAIPlayer';
import type { IAIUnitState } from './types';

import { expectedDamage } from './AIFireCoordinator';

/** The limbs each attack can use, in the order they are tried. */
const LIMBS: Partial<
  Record<PhysicalAttackType, readonly PhysicalAttackLimb[]>
> = {
  kick: ['rightLeg', 'leftLeg'],
  punch: ['rightArm', 'leftArm'],
  'brush-off': ['rightArm', 'leftArm'],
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
 * not, with the held weapons ahead of any that hits no harder. A Zweihander
 * pilot may also swing with both hands, which comes ahead on the same terms.
 */
export function openAttacks(
  best: PhysicalAttackType,
  { attackTypes, criticalSlots, weapons = [] }: IPhysicalAttackChoice,
  attackerTonnage: number,
  pilotingSkill: number,
  abilities: readonly string[] = [],
): readonly IPhysicalAttackOrder[] {
  const zweihander = hasSPA(abilities, 'zweihander');
  const swings = (attackType: PhysicalAttackType): IPhysicalAttackOrder[] => [
    ...(zweihander && isZweihanderPhysicalAttackType(attackType)
      ? [{ attackType, twoHandedZweihander: true }]
      : []),
    { attackType },
    // The other arm, when the target or the right arm rules that one out.
    ...(attackType === 'punch'
      ? [{ attackType, limb: 'leftArm' as const }]
      : []),
  ];
  if (attackTypes) return attackTypes.flatMap(swings);

  const bare: PhysicalAttackType[] = [
    best,
    ...(['kick', 'punch'] as const).filter((attackType) => attackType !== best),
  ];
  if (weapons.length === 0 && !zweihander) return bare.flatMap(swings);

  const damageOf = (order: IPhysicalAttackOrder) =>
    calculatePhysicalDamage({
      ...order,
      attackerCriticalSlots: criticalSlots,
      pilotAbilities: abilities,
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
  // Only a vibroblade's own size sets its damage, so ask about each arm.
  const damage = (order: IPhysicalAttackOrder) =>
    order.attackType === 'vibroblade'
      ? Math.max(
          ...(['rightArm', 'leftArm'] as const).map((limb) =>
            damageOf({ ...order, limb }),
          ),
        )
      : damageOf(order);
  return [...weapons, ...bare]
    .flatMap(swings)
    .sort((a, b) => damage(b) - damage(a));
}

/**
 * `choice.toHitFor`, refusing a charge or a jump attack whose damage to the
 * target less its damage to the attacker, times the chance to hit, is not more
 * than the volley given up for it: the best one against one of `targets`, or
 * nothing when no shooting is still ahead. MegaMek's bot scores neither attack
 * (PhysicalCalculator.java:78-81).
 */
export function weighedAgainstShooting(
  attacker: IAIUnitState,
  targets: readonly IAIUnitState[],
  choice: IPhysicalAttackChoice,
  attackerTonnage: number,
): IPhysicalAttackChoice['toHitFor'] {
  const { shootingStillAhead, toHitFor } = choice;
  if (!toHitFor) return toHitFor;
  const shooter = { ...attacker, weapons: shootingStillAhead ?? [] };
  const volley = Math.max(
    0,
    ...(shootingStillAhead
      ? targets.map((target) => expectedDamage(shooter, target))
      : []),
  );
  return (targetId, order) => {
    const toHit = toHitFor(targetId, order);
    if (toHit === null || !isMovementAttack(order.attackType)) return toHit;
    // The two damage rules read the weights, the distance run and the quirks.
    const damage = netPhysicalDamage({
      attackType: order.attackType,
      attackerTonnage,
      targetTonnage: choice.targetTonnages?.get(targetId),
      hexesMoved: attacker.hexesMoved,
      unitQuirks: choice.attackerQuirks,
      attackerCriticalSlots: choice.criticalSlots,
    } as IPhysicalAttackInput);
    return damage * getProbability(toHit) > volley ? toHit : null;
  };
}

/**
 * The first attack type that the rules accept, on `preferred` before any
 * other target, with the limb that hits most easily. Without `toHitFor` the
 * first type on the preferred target is taken as it is.
 */
export function firstLegalAttack(
  preferred: IAIUnitState,
  targets: readonly IAIUnitState[],
  attacks: readonly IPhysicalAttackOrder[],
  toHitFor: IPhysicalAttackChoice['toHitFor'],
): {
  readonly order: IPhysicalAttackOrder;
  readonly target: IAIUnitState;
} | null {
  if (!toHitFor) return { order: itemAt(attacks, 0), target: preferred };

  for (const target of [
    preferred,
    ...targets.filter((other) => other !== preferred),
  ]) {
    for (const attack of attacks) {
      let easiest = HIGHEST_ROLL + 1;
      let order: IPhysicalAttackOrder | undefined;
      for (const limb of LIMBS[attack.attackType] ?? [undefined]) {
        const candidate = { ...attack, ...(limb ? { limb } : {}) };
        const toHit = toHitFor(target.unitId, candidate);
        if (toHit !== null && toHit < easiest) {
          easiest = toHit;
          order = candidate;
        }
      }
      if (order) return { order, target };
    }
  }
  return null;
}
