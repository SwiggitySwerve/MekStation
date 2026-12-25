import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { FiringArc } from '@/types/gameplay';
import { hasNoArms } from '@/utils/gameplay/quirkModifiers';

import type { IPhysicalAttackInput, IPhysicalAttackRestriction } from './types';

import { HULL_DOWN_KICK_BLOCKED_REASON } from '../hullDownRestrictions';
import { physicalElevationRestriction } from './elevation';
import { selectedLegFired } from './jumpJetAttackEligibility';
import { kickLegLocation } from './kickLeg';
import {
  anyFrontLegDestroyed,
  anyKickLegDestroyed,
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
  const lost = input.attackerDestroyedLocations ?? [];
  return (
    input.targetDistance === 0 &&
    TANK_UNIT_TYPES.has(canonicalUnitType(input.targetUnitType) ?? '') &&
    !lost.includes('left_arm') &&
    !lost.includes('right_arm')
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
    return {
      allowed: false,
      reason: 'Only Meks can punch',
      reasonCode: 'AttackerNotMek',
    };
  }

  // PunchAttackAction.java:160-163: a quad's arm locations are front legs.
  if (input.attackerIsQuad) {
    return {
      allowed: false,
      reason: 'Quad Meks cannot punch',
      reasonCode: 'AttackerQuad',
    };
  }

  // PunchAttackAction.java:165-168
  if (input.attackerArmsFlipped) {
    return {
      allowed: false,
      reason: 'Cannot punch with arms flipped to the rear',
      reasonCode: 'ArmsFlipped',
    };
  }

  if (input.attackerProne && !proneMayPunch(input)) {
    return {
      allowed: false,
      reason: 'Cannot punch while prone',
      reasonCode: 'AttackerProne',
    };
  }

  const unitQuirks = input.unitQuirks ?? [];

  if (hasNoArms(unitQuirks)) {
    return {
      allowed: false,
      reason: 'No Arms quirk prevents punch attacks',
      reasonCode: 'NoArmsQuirk',
    };
  }

  if (selectedPunchArmDestroyed(input)) {
    return {
      allowed: false,
      reason: 'Punching arm missing',
      reasonCode: 'LimbMissing',
    };
  }

  // Per task 3.1: shoulder destroyed disqualifies the arm entirely.
  if (selectedArmActuatorDestroyed(input, ActuatorType.SHOULDER)) {
    return {
      allowed: false,
      reason: 'Shoulder actuator destroyed',
      reasonCode: 'ShoulderDestroyed',
    };
  }

  // Per task 3.1: the arm that fired a weapon this turn cannot punch.
  if (input.weaponsFiredFromArm && input.weaponsFiredFromArm.length > 0) {
    return {
      allowed: false,
      reason: 'Arm fired weapons this turn',
      reasonCode: 'WeaponFiredThisTurn',
    };
  }

  if (selectedArmShieldRaised(input)) {
    return {
      allowed: false,
      reason: 'Shield on the punching arm is raised',
      reasonCode: 'ShieldRaised',
    };
  }

  if (selectedArmCarryingCargo(input)) {
    return {
      allowed: false,
      reason: 'Arm is carrying cargo',
      reasonCode: 'AttackerCargoInteraction',
    };
  }

  const zweihanderRestriction = zweihanderDeclarationRestriction(input);
  if (!zweihanderRestriction.allowed) return zweihanderRestriction;

  // Per task 3.3: punch requires lower arm OR hand actuator present.
  // `undefined` means "caller didn't supply presence info" → fall back
  // to legacy behavior (allowed). Explicit `false` for both blocks the
  // attack.
  if (
    input.lowerArmActuatorPresent === false &&
    input.handActuatorPresent === false
  ) {
    return {
      allowed: false,
      reason: 'Lower-arm and hand actuators both missing',
      reasonCode: 'MissingActuator',
    };
  }

  // Per task 3.5: same limb already used this turn → reject.
  if (limbConflict(input.limb, input.limbsUsedThisTurn)) {
    return {
      allowed: false,
      reason: 'Limb already used this turn',
      reasonCode: 'SameLimbUsedThisTurn',
    };
  }

  const elevationRestriction = punchElevationRestriction(input);
  if (elevationRestriction) {
    return {
      allowed: false,
      reason: elevationRestriction,
      reasonCode: 'TargetElevationNotInRange',
    };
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
    return {
      allowed: false,
      reason: 'Target is not in the arm arc',
      reasonCode: 'TargetNotInArc',
    };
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
    return {
      allowed: false,
      reason: 'Only Meks can kick',
      reasonCode: 'AttackerNotMek',
    };
  }

  // KickAttackAction.java:165
  if (input.attackerStuck) {
    return {
      allowed: false,
      reason: 'Cannot kick while bogged down',
      reasonCode: 'AttackerStuck',
    };
  }

  if (input.attackerProne) {
    return {
      allowed: false,
      reason: 'Cannot kick while prone',
      reasonCode: 'AttackerProne',
    };
  }

  if (input.attackerHullDown) {
    return {
      allowed: false,
      reason: HULL_DOWN_KICK_BLOCKED_REASON,
      reasonCode: 'AttackerHullDown',
    };
  }

  const actuators = input.componentDamage.actuators;
  // A quad needs all four legs, the front two in its arm locations
  // (KickAttackAction.java:215-221). All four hips must work, which the hip
  // rule below already asks (TWRulesPhysical.java:415-423).
  if (
    anyKickLegDestroyed(input) ||
    (input.attackerIsQuad && anyFrontLegDestroyed(input))
  ) {
    return {
      allowed: false,
      reason: 'Leg missing',
      reasonCode: 'LimbMissing',
    };
  }

  // Per task 3.2: hip crit disqualifies the leg entirely.
  if (actuators[ActuatorType.HIP]) {
    return {
      allowed: false,
      reason: 'Hip actuator destroyed',
      reasonCode: 'HipDestroyed',
    };
  }

  // Per task 3.4: kick requires upper leg + foot actuators present.
  if (input.upperLegActuatorPresent === false) {
    return {
      allowed: false,
      reason: 'Upper leg actuator missing',
      reasonCode: 'MissingActuator',
    };
  }
  if (input.footActuatorPresent === false) {
    return {
      allowed: false,
      reason: 'Foot actuator missing',
      reasonCode: 'MissingActuator',
    };
  }

  // Only the leg that kicks (KickAttackAction.java:231-236).
  const legFired = kickLegLocation(input).endsWith('_arm')
    ? input.limb === 'leftLeg'
      ? input.leftFrontLegWeaponFiredThisTurn === true
      : input.rightFrontLegWeaponFiredThisTurn === true
    : selectedLegFired(input, input.limb === 'leftLeg' ? 'left' : 'right');
  if (legFired) {
    return {
      allowed: false,
      reason: 'A weapon fired from the selected leg this turn',
      reasonCode: 'LegWeaponFiredThisTurn',
    };
  }

  // Per task 3.5: same limb already used this turn → reject.
  if (limbConflict(input.limb, input.limbsUsedThisTurn)) {
    return {
      allowed: false,
      reason: 'Limb already used this turn',
      reasonCode: 'SameLimbUsedThisTurn',
    };
  }

  const elevationRestriction = physicalElevationRestriction(
    'kick',
    input.elevationContext,
  );
  if (elevationRestriction) {
    return {
      allowed: false,
      reason: elevationRestriction,
      reasonCode: 'TargetElevationNotInRange',
    };
  }

  // Forward only, unless a quad mule kicks behind (KickAttackAction.java:253-272).
  if (
    input.targetArcFromFeet !== undefined &&
    input.targetArcFromFeet !== FiringArc.Front &&
    !input.muleKick
  ) {
    return {
      allowed: false,
      reason: 'Target is not in the leg arc',
      reasonCode: 'TargetNotInArc',
    };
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
    return {
      allowed: false,
      reason: 'Only Meks can swing a physical weapon',
      reasonCode: 'AttackerNotMek',
    };
  }

  // ClubAttackAction.java:516
  if (input.attackerProne) {
    return {
      allowed: false,
      reason: 'Attacker is prone',
      reasonCode: 'AttackerProne',
    };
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

/**
 * Per `implement-physical-attack-phase` task 3.6: DFA requires the
 * attacker to have jumped this turn.
 */
