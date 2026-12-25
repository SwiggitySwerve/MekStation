import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { FiringArc } from '@/types/gameplay';
import { usesCoreStrikeProne } from '@/utils/gameplay/coreRules';
import { hasNoArms } from '@/utils/gameplay/quirkModifiers';

import {
  carriedPhysicalWeapons,
  isIndustrialTool,
  isTorsoLimb,
  weaponLocationOfLimb,
} from './carriedWeapons';
import {
  attackerLocationDestroyed,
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
  type PhysicalAttackLimb,
} from './types';

/**
 * Hand weapons are in an arm. A wrecking ball is only when the attack names
 * one, and nothing in a torso is (ClubAttackAction.java:361).
 */
export function meleeWeaponIsArmMounted(input: IPhysicalAttackInput): boolean {
  if (isTorsoLimb(input.limb)) return false;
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
    attackType !== 'wrecking-ball' &&
    !isIndustrialTool(attackType)
  );
}

/** The mount the attack swings from, as the critical slots key it. */
function selectedWeaponLimb(input: IPhysicalAttackInput): PhysicalAttackLimb {
  if (isTorsoLimb(input.limb)) return input.limb as PhysicalAttackLimb;
  return selectedArmLocation(input) === 'left_arm' ? 'leftArm' : 'rightArm';
}

/**
 * The attacker must hold the weapon, undamaged, in the swinging arm
 * (ClubAttackAction.java:470).
 */
export function meleeWeaponCarriedRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (input.attackerCriticalSlots === undefined) return undefined;

  const limb = selectedWeaponLimb(input);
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
 * A weapon swings into its arm's arc; a two-handed swing only forward, and a
 * torso tool the way it faces (ClubAttackAction.java:488-506).
 */
export function meleeWeaponArcRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  const arc = input.targetArcFromTorso;
  if (arc !== undefined && isTorsoLimb(input.limb)) {
    const rear = carriedPhysicalWeapons(input.attackerCriticalSlots).some(
      (carried) =>
        carried.attackType === input.attackType &&
        carried.limb === input.limb &&
        carried.rear,
    );
    return arc === (rear ? FiringArc.Rear : FiringArc.Front)
      ? undefined
      : blocked('Target is not in the tool arc', 'TargetNotInArc');
  }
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
 * and a prone one must stand a level higher (TWRulesPhysical.java:362-366), or
 * under the Core house rule on the same one (CoreRulesPhysical.java:285).
 */
export function meleeWeaponElevationRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  const context = input.elevationContext;
  const difference =
    input.elevationDifference ??
    (context && context.targetBaseElevation - context.attackerBaseElevation);
  // A flying VTOL or WiGE may be up to three levels above the attacker's base
  // (ClubAttackAction.java:446-451).
  const outOfReach =
    (input.targetIsAirborneVTOLorWIGE
      ? (difference ?? 0) < 0 || (difference ?? 0) > 3
      : !verticalBandsOverlap({ ...input, elevationDifference: difference })) ||
    (input.targetProne === true &&
      (difference ?? 0) !== 1 &&
      !((difference ?? 0) === 0 && usesCoreStrikeProne(input.optionalRules)));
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

/** What a quad may swing (ClubAttackAction.java:330-346). */
const QUAD_WEAPONS: ReadonlySet<string> = new Set([
  'backhoe',
  'wrecking-ball',
  'dual-saw',
  'combine',
  'chainsaw',
]);

/** Frame/quirk limits for melee weapons. */
export function meleeWeaponFrameRestriction(
  input: IPhysicalAttackInput,
  armMounted: boolean,
): IPhysicalAttackRestriction | undefined {
  if (input.attackerIsQuad && !QUAD_WEAPONS.has(input.attackType)) {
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

  const location = weaponLocationOfLimb(input.limb);
  if (
    isTorsoLimb(input.limb) &&
    location &&
    attackerLocationDestroyed(input, location)
  ) {
    return blocked('Melee weapon location missing', 'LimbMissing');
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
