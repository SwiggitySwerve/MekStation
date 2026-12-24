/**
 * Which leg a kick swings from. A quad kicks with its front legs, which sit in
 * its arm locations, and mule kicks with its rear ones
 * (KickAttackAction.java:94-108, 186-199, TWGameManager.java:12850-12856).
 */
import type { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { FiringArc, type IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  PhysicalAttackLimb,
  PhysicalAttackType,
} from './types';

import { determineArc } from '../firingArcs';

type KickInput = Pick<
  IPhysicalAttackInput,
  'attackerIsQuad' | 'muleKick' | 'limb' | 'componentDamage'
>;

/** A kick with no leg named is read as the right one. */
export function kickLegLocation(
  input: Pick<KickInput, 'attackerIsQuad' | 'muleKick' | 'limb'>,
): 'left_leg' | 'right_leg' | 'left_arm' | 'right_arm' {
  const side = input.limb === 'leftLeg' ? 'left' : 'right';
  return input.attackerIsQuad && !input.muleKick
    ? `${side}_arm`
    : `${side}_leg`;
}

/**
 * The kicking leg's own actuator hits (KickAttackAction.java:110-121, 317-329).
 * A unit with no per-location record falls back to the whole unit's.
 */
export function kickActuatorDestroyed(
  input: KickInput,
  actuator: ActuatorType,
): boolean {
  const byLocation = input.componentDamage.actuatorsByLocation;
  if (byLocation === undefined) {
    return input.componentDamage.actuators[actuator] === true;
  }
  return byLocation[kickLegLocation(input)]?.[actuator] === true;
}

/**
 * A quad mule kicks what stands behind its legs, whatever its torso does
 * (KickAttackAction.java:266-272).
 */
export function isMuleKick(
  attacker: IUnitGameState,
  target: IUnitGameState,
): boolean {
  if (attacker.isQuad !== true) return false;
  const legs = {
    unitId: attacker.id,
    coord: attacker.position,
    facing: attacker.facing,
    prone: false,
  };
  return determineArc(legs, target.position).arc === FiringArc.Rear;
}

/** Which of a quad's front legs, its arm locations, fired this turn. */
export function frontLegsFired(usage: {
  readonly weaponsFiredFromLeftArm?: readonly string[];
  readonly weaponsFiredFromRightArm?: readonly string[];
}): Pick<
  IPhysicalAttackInput,
  'leftFrontLegWeaponFiredThisTurn' | 'rightFrontLegWeaponFiredThisTurn'
> {
  return {
    leftFrontLegWeaponFiredThisTurn:
      (usage.weaponsFiredFromLeftArm?.length ?? 0) > 0,
    rightFrontLegWeaponFiredThisTurn:
      (usage.weaponsFiredFromRightArm?.length ?? 0) > 0,
  };
}

/**
 * The limb whose slots a blow strikes with, for what answers it: a quad's
 * front kick strikes with the arm location.
 */
export function strikingLimb(
  attackType: PhysicalAttackType,
  limb: PhysicalAttackLimb | undefined,
  striker: IUnitGameState | undefined,
  struck: IUnitGameState | undefined,
): PhysicalAttackLimb | undefined {
  if (attackType !== 'kick' || !striker?.isQuad) return limb;
  if (struck && isMuleKick(striker, struck)) return limb;
  return limb === 'leftLeg' ? 'leftArm' : 'rightArm';
}
