import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { FiringArc } from '@/types/gameplay';
import { hasNoArms } from '@/utils/gameplay/quirkModifiers';

import { carriedPhysicalWeapons } from './carriedWeapons';
import {
  selectedArmActuatorDestroyed,
  selectedArmActuatorDown,
  selectedArmCarryingCargo,
  selectedArmLocation,
  selectedPunchArmDestroyed,
} from './restrictionLimbValidationHelpers';
import { blocked, verticalBandsOverlap } from './restrictionValidationShared';
import {
  type IPhysicalAttackInput,
  type IPhysicalAttackRestriction,
} from './types';

/**
 * Hand weapons are in an arm. A wrecking ball is only when the attack names one
 * (ClubAttackAction.java:361).
 */
export function meleeWeaponIsArmMounted(input: IPhysicalAttackInput): boolean {
  return (
    input.attackType !== 'wrecking-ball' ||
    input.limb !== undefined ||
    input.arm !== undefined
  );
}

/**
 * Whether the melee weapon requires a working hand actuator. A retractable
 * blade does: MegaMek exempts the flail, lance and wrecking ball but not the
 * blade (ClubAttackAction.java:364-379, 48fcb2f64).
 */
export function meleeWeaponNeedsHand(
  attackType: IPhysicalAttackInput['attackType'],
): boolean {
  return (
    attackType !== 'flail' &&
    attackType !== 'lance' &&
    attackType !== 'wrecking-ball'
  );
}

/**
 * The attacker must hold the weapon, undamaged, in the swinging arm
 * (ClubAttackAction.java:470).
 */
export function meleeWeaponCarriedRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (input.attackerCriticalSlots === undefined) return undefined;

  const location = selectedArmLocation(input);
  const limb = location === 'left_arm' ? 'leftArm' : 'rightArm';
  const weapon = carriedPhysicalWeapons(input.attackerCriticalSlots).find(
    (carried) =>
      carried.attackType === input.attackType && carried.limb === limb,
  );
  if (!weapon) {
    return blocked(
      'The swinging arm does not hold this weapon',
      'WeaponNotCarried',
    );
  }
  return weapon.damaged
    ? blocked('The weapon is damaged', 'WeaponDamaged')
    : undefined;
}

/**
 * A weapon swings into its arm's arc; a two-handed swing only forward
 * (ClubAttackAction.java:488-506).
 */
export function meleeWeaponArcRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  const arc = input.targetArcFromTorso;
  if (arc === undefined || arc === FiringArc.Front) return undefined;

  const side =
    selectedArmLocation(input) === 'left_arm'
      ? FiringArc.Left
      : FiringArc.Right;
  return input.twoHandedZweihander !== true && arc === side
    ? undefined
    : blocked('Target is not in the arm arc', 'TargetNotInArc');
}

/**
 * The target must reach the attacker's levels (ClubAttackAction.java:476-485),
 * and a prone one must stand a level higher (TWRulesPhysical.java:362-366).
 */
export function meleeWeaponElevationRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  const context = input.elevationContext;
  const difference =
    input.elevationDifference ??
    (context && context.targetBaseElevation - context.attackerBaseElevation);
  const outOfReach =
    !verticalBandsOverlap({ ...input, elevationDifference: difference }) ||
    (input.targetProne === true && (difference ?? 0) !== 1);
  return outOfReach
    ? blocked('Target elevation not in range', 'TargetElevationNotInRange')
    : undefined;
}

/** Retractable blade must be extended when declared. */
export function meleeWeaponExtendedRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (
    input.attackType === 'retractable-blade' &&
    input.retractableBladeExtended === false
  ) {
    return blocked(
      'Retractable blade is not extended',
      'RetractableBladeNotExtended',
    );
  }

  return undefined;
}

function selectedArmHasClaw(input: IPhysicalAttackInput): boolean {
  return selectedArmLocation(input) === 'left_arm'
    ? input.leftArmHasClaw === true
    : input.rightArmHasClaw === true;
}

/** Frame/quirk limits for arm-mounted melee weapons. */
export function meleeWeaponFrameRestriction(
  input: IPhysicalAttackInput,
  armMounted: boolean,
): IPhysicalAttackRestriction | undefined {
  if (input.attackerIsQuad && input.attackType !== 'wrecking-ball') {
    return blocked(
      'Quad BattleMechs cannot use this melee weapon',
      'AttackerQuad',
    );
  }

  if (armMounted && hasNoArms(input.unitQuirks ?? [])) {
    return blocked(
      'No Arms quirk prevents arm-mounted melee attacks',
      'NoArmsQuirk',
    );
  }

  return undefined;
}

/** Prior-action limits (fired weapons / cargo) for arm-mounted melee. */
export function meleeWeaponPriorActionRestriction(
  input: IPhysicalAttackInput,
  armMounted: boolean,
): IPhysicalAttackRestriction | undefined {
  if (
    armMounted &&
    input.weaponsFiredFromArm &&
    input.weaponsFiredFromArm.length > 0
  ) {
    return blocked('Arm fired weapons this turn', 'WeaponFiredThisTurn');
  }

  if (armMounted && selectedArmCarryingCargo(input)) {
    return blocked('Arm is carrying cargo', 'AttackerCargoInteraction');
  }

  return undefined;
}

/**
 * Limb and actuator integrity for arm-mounted melee weapons. A destroyed upper
 * or lower arm only makes the attack harder (`appendMeleeArmActuatorModifiers`;
 * ClubAttackAction.java:409-431, 48fcb2f64).
 */
export function meleeWeaponArmRestriction(
  input: IPhysicalAttackInput,
  armMounted: boolean,
  needsHand: boolean,
): IPhysicalAttackRestriction | undefined {
  if (armMounted && selectedPunchArmDestroyed(input)) {
    return blocked('Melee weapon arm missing', 'LimbMissing');
  }

  if (
    armMounted &&
    selectedArmActuatorDestroyed(input, ActuatorType.SHOULDER)
  ) {
    return blocked('Shoulder actuator destroyed', 'ShoulderDestroyed');
  }

  if (
    armMounted &&
    needsHand &&
    !selectedArmHasClaw(input) &&
    selectedArmActuatorDown(input, ActuatorType.HAND)
  ) {
    return blocked('Hand actuator missing or destroyed', 'MissingActuator');
  }

  return undefined;
}
