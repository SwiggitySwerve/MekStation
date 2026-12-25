import {
  calculatePhysicalDamage,
  type IPhysicalAttackInput,
  isZweihanderPhysicalAttackType,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from '@/utils/gameplay/physicalAttacks';
import { limbsOfOrder } from '@/utils/gameplay/physicalAttacks/bothArms';
import { isMovementAttack } from '@/utils/gameplay/physicalAttacks/chargeAndFire';
import { netPhysicalDamage } from '@/utils/gameplay/physicalAttacks/physicalDamage';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { getProbability } from '@/utils/gameplay/toHit';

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

/** The damage of an order that hits, both punches of one with both arms. */
export function damageOfOrder(
  order: IPhysicalAttackOrder,
  { criticalSlots }: IPhysicalAttackChoice,
  attackerTonnage: number,
  pilotingSkill: number,
  abilities: readonly string[] = [],
): number {
  const { limb: ordered, ...attack } = order;
  const damageWith = (limb: PhysicalAttackLimb | undefined) =>
    calculatePhysicalDamage({
      ...attack,
      limb,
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
  if (order.attackType === 'vibroblade' && !ordered) {
    return Math.max(damageWith('rightArm'), damageWith('leftArm'));
  }
  return limbsOfOrder(ordered)
    .map(damageWith)
    .reduce((sum, damage) => sum + damage, 0);
}

/**
 * The attacks to try, in order. An order that is open to only some attacks
 * keeps them; otherwise `best`, then whichever of a kick and a punch it is
 * not, with the held weapons ahead of any that hits no harder. A Zweihander
 * pilot may also swing with both hands, which comes ahead on the same terms.
 */
export function openAttacks(
  best: PhysicalAttackType,
  { attackTypes, weapons = [] }: IPhysicalAttackChoice,
  damage: (order: IPhysicalAttackOrder) => number,
  abilities: readonly string[] = [],
): readonly IPhysicalAttackOrder[] {
  const zweihander = hasSPA(abilities, 'zweihander');
  const swings = (attackType: PhysicalAttackType): IPhysicalAttackOrder[] => [
    ...(zweihander && isZweihanderPhysicalAttackType(attackType)
      ? [{ attackType, twoHandedZweihander: true }]
      : []),
    { attackType },
    ...(attackType === 'punch'
      ? [{ attackType, limb: 'bothArms' as const }]
      : []),
  ];
  if (attackTypes) return attackTypes.flatMap(swings);

  const bare: PhysicalAttackType[] = [
    best,
    ...(['kick', 'punch'] as const).filter((attackType) => attackType !== best),
  ];
  if (weapons.length === 0 && !zweihander) return bare.flatMap(swings);

  // Blow for blow: two punches do not come ahead of a weapon that hits harder.
  const blow = ({ limb, ...order }: IPhysicalAttackOrder) =>
    damage(limb === 'bothArms' ? order : { ...order, limb });
  return [...weapons, ...bare]
    .flatMap(swings)
    .sort((a, b) => blow(b) - blow(a));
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

const isBare = ({ attackType }: IPhysicalAttackOrder): boolean =>
  attackType === 'kick' || attackType === 'punch';

/**
 * The first attack that the rules accept, on `preferred` before any other
 * target, with the limb that hits most easily. When that is a kick or a punch,
 * it is the one of them worth most: its damage times the chance to hit
 * (PhysicalCalculator.java:358-437). Without `toHitFor` the first type on the
 * preferred target is taken as it is.
 */
export function firstLegalAttack(
  preferred: IAIUnitState,
  targets: readonly IAIUnitState[],
  attacks: readonly IPhysicalAttackOrder[],
  toHitFor: IPhysicalAttackChoice['toHitFor'],
  damage: (order: IPhysicalAttackOrder) => number,
): {
  readonly order: IPhysicalAttackOrder;
  readonly target: IAIUnitState;
} | null {
  // Whether both arms may punch is for the rules to say.
  if (!toHitFor) {
    const [order] = attacks.filter(({ limb }) => limb !== 'bothArms');
    return order ? { order, target: preferred } : null;
  }

  for (const target of [
    preferred,
    ...targets.filter((other) => other !== preferred),
  ]) {
    let best: IPhysicalAttackOrder | undefined;
    let bestWorth = 0;
    for (const attack of attacks) {
      let easiest = HIGHEST_ROLL + 1;
      let order: IPhysicalAttackOrder | undefined;
      const limbs = attack.limb
        ? [attack.limb]
        : (LIMBS[attack.attackType] ?? [undefined]);
      for (const limb of limbs) {
        const candidate = { ...attack, ...(limb ? { limb } : {}) };
        const toHit = toHitFor(target.unitId, candidate);
        if (toHit !== null && toHit < easiest) {
          easiest = toHit;
          order = candidate;
        }
      }
      if (!order || (best && !isBare(order))) continue;
      if (!isBare(order)) return { order, target };
      const worth = getProbability(easiest) * damage(order);
      if (!best || worth > bestWorth) {
        best = order;
        bestWorth = worth;
      }
    }
    if (best) return { order: best, target };
  }
  return null;
}
