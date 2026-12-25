/**
 * One punch order for both arms. It is one attack, rolled arm by arm, left
 * first (PunchAttackAction.java BOTH, TWGameManager.java:29772-29785), and the
 * record holds a punch for each arm. MegaMek 48fcb2f64.
 */
import type {
  IPhysicalAttackInput,
  IPhysicalAttackOption,
  PhysicalAttackLimb,
  PhysicalOrderLimb,
} from './types';

const BOTH_ARMS = ['leftArm', 'rightArm'] as const;

/** The limbs an order strikes with, in the order they are rolled. */
export function limbsOfOrder(
  limb: PhysicalOrderLimb | undefined,
): readonly (PhysicalAttackLimb | undefined)[] {
  return limb === 'bothArms' ? BOTH_ARMS : [limb];
}

/** The blows of an order: `input` itself, or one punch for each arm. */
export function blowsOfOrder(
  input: IPhysicalAttackInput,
  limb: PhysicalOrderLimb | null | undefined,
): readonly IPhysicalAttackInput[] {
  if (limb !== 'bothArms') return [input];
  return BOTH_ARMS.map((arm) => ({
    ...input,
    limb: arm,
    arm: arm === 'leftArm' ? 'left' : 'right',
    twoHandedZweihander: false,
  }));
}

/**
 * The row for both arms, from the two rows for one; nothing unless both may
 * strike. Its number is the harder of the two and its damage is their sum.
 */
export function bothArmsOption(
  punches: readonly IPhysicalAttackOption[],
): readonly IPhysicalAttackOption[] {
  const [left, right] = punches;
  if (!left || !right) return [];
  if (punches.some((arm) => arm.restrictionsFailed.length > 0)) return [];
  return [
    {
      ...left,
      limb: 'bothArms',
      arms: punches,
      toHit:
        right.toHit.finalToHit > left.toHit.finalToHit
          ? right.toHit
          : left.toHit,
      damage: {
        ...left.damage,
        targetDamage: left.damage.targetDamage + right.damage.targetDamage,
        damageOnSpikes: undefined,
      },
    },
  ];
}
