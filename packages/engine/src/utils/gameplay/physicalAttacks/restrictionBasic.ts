import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { hasNoArms } from '@/utils/gameplay/quirkModifiers';

import type { IPhysicalAttackInput, IPhysicalAttackRestriction } from './types';

import { HULL_DOWN_KICK_BLOCKED_REASON } from '../hullDownRestrictions';
import { physicalElevationRestriction } from './elevation';
import { selectedLegFired } from './jumpJetAttackEligibility';
import {
  anyFrontLegDestroyed,
  anyKickLegDestroyed,
  meleeWeaponArcRestriction,
  meleeWeaponArmRestriction,
  meleeWeaponCarriedRestriction,
  meleeWeaponElevationRestriction,
  meleeWeaponExtendedRestriction,
  meleeWeaponFrameRestriction,
  meleeWeaponIsArmMounted,
  meleeWeaponNeedsHand,
  meleeWeaponPriorActionRestriction,
  selectedArmCarryingCargo,
  selectedArmShieldRaised,
  selectedPunchArmDestroyed,
  zweihanderDeclarationRestriction,
} from './restrictionActionValidationHelpers';
import {
  explicitNonMekUnitType,
  limbConflict,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';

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

  const unitQuirks = input.unitQuirks ?? [];

  if (hasNoArms(unitQuirks)) {
    return {
      allowed: false,
      reason: 'No Arms quirk prevents punch attacks',
      reasonCode: 'NoArmsQuirk',
    };
  }

  const actuators = input.componentDamage.actuators;

  if (selectedPunchArmDestroyed(input)) {
    return {
      allowed: false,
      reason: 'Punching arm missing',
      reasonCode: 'LimbMissing',
    };
  }

  // Per task 3.1: shoulder destroyed disqualifies the arm entirely.
  if (actuators[ActuatorType.SHOULDER]) {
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

  const elevationRestriction = physicalElevationRestriction(
    'punch',
    input.elevationContext,
  );
  if (elevationRestriction) {
    return {
      allowed: false,
      reason: elevationRestriction,
      reasonCode: 'TargetElevationNotInRange',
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
  // A mule kick also needs the front legs, which a quad carries in its arm
  // locations (KickAttackAction.java:215-222). All four hips must work, which
  // the hip rule below already asks (TWRulesPhysical.java:415-423).
  if (
    anyKickLegDestroyed(input) ||
    (input.muleKick && anyFrontLegDestroyed(input))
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

  if (selectedLegFired(input, input.limb === 'leftLeg' ? 'left' : 'right')) {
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
