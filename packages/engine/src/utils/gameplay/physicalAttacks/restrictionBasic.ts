import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { FiringArc } from '@/types/gameplay';
import { hasNoArms } from '@/utils/gameplay/quirkModifiers';

import type { IPhysicalAttackInput, IPhysicalAttackRestriction } from './types';

import { HULL_DOWN_KICK_BLOCKED_REASON } from '../hullDownRestrictions';
import { physicalElevationRestriction } from './elevation';
import { selectedLegFired } from './jumpJetAttackEligibility';
import { kickLegLocation } from './kickLeg';
import { blocked } from './restrictionAttackerState';
import {
  anyKickLegDestroyed,
  eitherArmDestroyed,
  selectedArmActuatorDestroyed,
  selectedArmCarryingCargo,
  selectedArmLocation,
  selectedArmShieldRaised,
  selectedPunchArmDestroyed,
  zweihanderDeclarationRestriction,
} from './restrictionLimbValidationHelpers';
import {
  meleeWeaponArcRestriction,
  meleeWeaponArmRestriction,
  meleeWeaponCarriedRestriction,
  meleeWeaponElevationRestriction,
  meleeWeaponExtendedRestriction,
  meleeWeaponFrameRestriction,
  meleeWeaponIsArmMounted,
  meleeWeaponNeedsHand,
  meleeWeaponPriorActionRestriction,
} from './restrictionMeleeWeaponValidationHelpers';
import {
  canonicalUnitType,
  explicitNonMekUnitType,
  limbConflict,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';

/** MegaMek's Tank and its subclasses, VTOL and support vehicle. */
const TANK_UNIT_TYPES: ReadonlySet<string> = new Set([
  'vehicle',
  'vtol',
  'supportvehicle',
]);

/**
 * A prone 'Mech punches only a vehicle in its own hex, with both arms still on
 * (PunchAttackAction.java:265-277).
 */
function proneMayPunch(input: IPhysicalAttackInput): boolean {
  return (
    input.targetDistance === 0 &&
    TANK_UNIT_TYPES.has(canonicalUnitType(input.targetUnitType) ?? '') &&
    !eitherArmDestroyed(input)
  );
}

/**
 * The target must span the arms' level, which hull down lowers by one
 * (PunchAttackAction.java:106-110, 171-175), and a prone one must lie one level
 * above the attacker's base (:176-183). Unchecked when no levels are known.
 */
function punchElevationRestriction(input: IPhysicalAttackInput): string | null {
  const context = input.elevationContext;
  if (!context) return null;
  const proneOutOfReach =
    input.targetProne === true &&
    context.targetBaseElevation !== context.attackerBaseElevation + 1;
  if (proneOutOfReach) return 'Target elevation not in range';
  return physicalElevationRestriction('punch', {
    ...context,
    attackerArmElevation:
      context.attackerArmElevation - (input.attackerHullDown ? 1 : 0),
  });
}

export function canPunch(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const sharedRestriction = sharedPhysicalTargetRestriction(input);
  if (!sharedRestriction.allowed) return sharedRestriction;

  // PunchAttackAction.java:156
  if (explicitNonMekUnitType(input.attackerUnitType)) {
    return blocked('Only Meks can punch', 'AttackerNotMek');
  }

  // PunchAttackAction.java:160-163: a quad's arm locations are front legs.
  if (input.attackerIsQuad) {
    return blocked('Quad Meks cannot punch', 'AttackerQuad');
  }

  // PunchAttackAction.java:165-168
  if (input.attackerArmsFlipped) {
    return blocked('Cannot punch with arms flipped to the rear', 'ArmsFlipped');
  }

  if (input.attackerProne && !proneMayPunch(input)) {
    return blocked('Cannot punch while prone', 'AttackerProne');
  }

  const unitQuirks = input.unitQuirks ?? [];

  if (hasNoArms(unitQuirks)) {
    return blocked('No Arms quirk prevents punch attacks', 'NoArmsQuirk');
  }

  if (selectedPunchArmDestroyed(input)) {
    return blocked('Punching arm missing', 'LimbMissing');
  }

  // Shoulder destroyed disqualifies the arm entirely.
  if (selectedArmActuatorDestroyed(input, ActuatorType.SHOULDER)) {
    return blocked('Shoulder actuator destroyed', 'ShoulderDestroyed');
  }

  // The arm that fired a weapon this turn cannot punch.
  if (input.weaponsFiredFromArm && input.weaponsFiredFromArm.length > 0) {
    return blocked('Arm fired weapons this turn', 'WeaponFiredThisTurn');
  }

  if (selectedArmShieldRaised(input)) {
    return blocked('Shield on the punching arm is raised', 'ShieldRaised');
  }

  if (selectedArmCarryingCargo(input)) {
    return blocked('Arm is carrying cargo', 'AttackerCargoInteraction');
  }

  const zweihanderRestriction = zweihanderDeclarationRestriction(input);
  if (!zweihanderRestriction.allowed) return zweihanderRestriction;

  // Punch requires lower arm OR hand actuator present.
  // `undefined` means "caller didn't supply presence info" → fall back
  // to legacy behavior (allowed). Explicit `false` for both blocks the
  // attack.
  if (
    input.lowerArmActuatorPresent === false &&
    input.handActuatorPresent === false
  ) {
    return blocked(
      'Lower-arm and hand actuators both missing',
      'MissingActuator',
    );
  }

  // Same limb already used this turn → reject.
  if (limbConflict(input.limb, input.limbsUsedThisTurn)) {
    return blocked('Limb already used this turn', 'SameLimbUsedThisTurn');
  }

  const elevationRestriction = punchElevationRestriction(input);
  if (elevationRestriction) {
    return blocked(elevationRestriction, 'TargetElevationNotInRange');
  }

  // The torso's facing: each arm reaches forward and to its own side, a
  // tripod's only forward (PunchAttackAction.java:241-282). A prone Mek's punch
  // has no arc (:265-283).
  const arc = input.attackerProne ? undefined : input.targetArcFromTorso;
  const side =
    selectedArmLocation(input) === 'left_arm'
      ? FiringArc.Left
      : FiringArc.Right;
  if (
    arc !== undefined &&
    arc !== FiringArc.Front &&
    (input.attackerIsTripod || arc !== side)
  ) {
    return blocked('Target is not in the arm arc', 'TargetNotInArc');
  }

  return { allowed: true };
}

export function canKick(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const sharedRestriction = sharedPhysicalTargetRestriction(input);
  if (!sharedRestriction.allowed) return sharedRestriction;

  // KickAttackAction.java:161
  if (explicitNonMekUnitType(input.attackerUnitType)) {
    return blocked('Only Meks can kick', 'AttackerNotMek');
  }

  // KickAttackAction.java:165
  if (input.attackerStuck) {
    return blocked('Cannot kick while bogged down', 'AttackerStuck');
  }

  if (input.attackerProne) {
    return blocked('Cannot kick while prone', 'AttackerProne');
  }

  if (input.attackerHullDown) {
    return blocked(HULL_DOWN_KICK_BLOCKED_REASON, 'AttackerHullDown');
  }

  const actuators = input.componentDamage.actuators;
  // A quad needs all four legs, the front two in its arm locations
  // (KickAttackAction.java:215-221). All four hips must work, which the hip
  // rule below already asks (TWRulesPhysical.java:415-423).
  if (
    anyKickLegDestroyed(input) ||
    (input.attackerIsQuad && eitherArmDestroyed(input))
  ) {
    return blocked('Leg missing', 'LimbMissing');
  }

  // Hip crit disqualifies the leg entirely.
  if (actuators[ActuatorType.HIP]) {
    return blocked('Hip actuator destroyed', 'HipDestroyed');
  }

  // Kick requires upper leg + foot actuators present.
  if (input.upperLegActuatorPresent === false) {
    return blocked('Upper leg actuator missing', 'MissingActuator');
  }
  if (input.footActuatorPresent === false) {
    return blocked('Foot actuator missing', 'MissingActuator');
  }

  // Only the leg that kicks (KickAttackAction.java:231-236).
  const legFired = kickLegLocation(input).endsWith('_arm')
    ? input.limb === 'leftLeg'
      ? input.leftFrontLegWeaponFiredThisTurn === true
      : input.rightFrontLegWeaponFiredThisTurn === true
    : selectedLegFired(input, input.limb === 'leftLeg' ? 'left' : 'right');
  if (legFired) {
    return blocked(
      'A weapon fired from the selected leg this turn',
      'LegWeaponFiredThisTurn',
    );
  }

  // Same limb already used this turn → reject.
  if (limbConflict(input.limb, input.limbsUsedThisTurn)) {
    return blocked('Limb already used this turn', 'SameLimbUsedThisTurn');
  }

  const elevationRestriction = physicalElevationRestriction(
    'kick',
    input.elevationContext,
  );
  if (elevationRestriction) {
    return blocked(elevationRestriction, 'TargetElevationNotInRange');
  }

  // Forward only, unless a quad mule kicks behind (KickAttackAction.java:253-272).
  if (
    input.targetArcFromFeet !== undefined &&
    input.targetArcFromFeet !== FiringArc.Front &&
    !input.muleKick
  ) {
    return blocked('Target is not in the leg arc', 'TargetNotInArc');
  }

  return { allowed: true };
}

export function canMeleeWeapon(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const sharedRestriction = sharedPhysicalTargetRestriction(input);
  if (!sharedRestriction.allowed) return sharedRestriction;

  // ClubAttackAction.java:305
  if (explicitNonMekUnitType(input.attackerUnitType)) {
    return blocked('Only Meks can swing a physical weapon', 'AttackerNotMek');
  }

  // ClubAttackAction.java:516
  if (input.attackerProne) {
    return blocked('Attacker is prone', 'AttackerProne');
  }

  const armMounted = meleeWeaponIsArmMounted(input);
  const needsHand = meleeWeaponNeedsHand(input.attackType);
  const zweihanderRestriction = zweihanderDeclarationRestriction(input);
  if (!zweihanderRestriction.allowed) return zweihanderRestriction;

  const restriction =
    meleeWeaponCarriedRestriction(input) ??
    meleeWeaponExtendedRestriction(input) ??
    meleeWeaponFrameRestriction(input, armMounted) ??
    meleeWeaponPriorActionRestriction(input, armMounted) ??
    meleeWeaponArmRestriction(input, armMounted, needsHand) ??
    meleeWeaponElevationRestriction(input) ??
    meleeWeaponArcRestriction(input);

  if (restriction) return restriction;

  return { allowed: true };
}
