import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { hasBarrelFist } from '@/utils/gameplay/quirkModifiers';

import type {
  IPhysicalAttackInput,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import {
  FOOT_KICK_MODIFIER,
  CLAW_PUNCH_TO_HIT_MODIFIER,
  HAND_PUNCH_MODIFIER,
  KICK_TO_HIT_BONUS,
  LOWER_ARM_PUNCH_MODIFIER,
  LOWER_LEG_KICK_MODIFIER,
  PUSH_TO_HIT_BONUS,
  SHOULDER_PUSH_MODIFIER,
  UPPER_ARM_PUNCH_MODIFIER,
  UPPER_LEG_KICK_MODIFIER,
} from './constants';
import { kickActuatorDestroyed } from './kickLeg';
import {
  armActuatorDown,
  selectedArmActuatorDown,
} from './restrictionLimbValidationHelpers';
import {
  canCharge,
  canDFA,
  canKick,
  canPunch,
  canPush,
  canTripPhysical,
} from './restrictions';
import { stompsInfantry } from './restrictionValidationShared';
import {
  appendCommonModifiers,
  appendBattleFistModifier,
  appendOverheadArmsModifier,
  selectedPunchArm,
  appendPilotingDifferentialModifier,
  appendDfaTargetClassModifier,
  appendDarknessPhysicalModifiers,
  appendFrogmanPhysicalModifier,
  appendPilotAdvantageModifiers,
  appendZweihanderOffArmActuatorModifiers,
  gunEmplacementAutomaticSuccess,
  hasPlaytest3Rule,
  selectedPunchArmHasClaw,
} from './toHitValidationCommon';
import { getTripAttackBaseToHitAdjustment } from './tripEligibility';

export function calculatePunchToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canPunch(input);
  if (!restriction.allowed) {
    return {
      baseToHit: input.pilotingSkill,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }

  const automaticSuccess = gunEmplacementAutomaticSuccess(input);
  if (automaticSuccess) return automaticSuccess;

  const modifiers: IPhysicalModifier[] = [];
  if (selectedArmActuatorDown(input, ActuatorType.UPPER_ARM)) {
    modifiers.push({
      name: 'Upper arm actuator destroyed',
      value: UPPER_ARM_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }

  if (selectedArmActuatorDown(input, ActuatorType.LOWER_ARM)) {
    modifiers.push({
      name: 'Lower arm actuator missing or destroyed',
      value: LOWER_ARM_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }

  // A missing hand counts like a destroyed one (PunchAttackAction.java:321-329).
  const usingClaws = selectedPunchArmHasClaw(input);
  if (
    !usingClaws &&
    selectedArmActuatorDown(input, ActuatorType.HAND) &&
    !hasBarrelFist(input.unitQuirks ?? [], selectedPunchArm(input))
  ) {
    modifiers.push({
      name: 'Hand actuator missing or destroyed',
      value: HAND_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }

  if (usingClaws) {
    modifiers.push({
      name: 'Using Claws',
      value: hasPlaytest3Rule(input.optionalRules)
        ? 0
        : CLAW_PUNCH_TO_HIT_MODIFIER,
      source: 'physical-equipment',
    });
  }
  appendZweihanderOffArmActuatorModifiers(modifiers, input);

  // Only the punch at a vehicle in its own hex gets this far while prone
  // (PunchAttackAction.java:272).
  if (input.attackerProne) {
    modifiers.push({ name: 'Attacker is prone', value: 2, source: 'other' });
  }

  appendCommonModifiers(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendBattleFistModifier(modifiers, input);
  appendOverheadArmsModifier(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);

  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);

  return {
    baseToHit: input.pilotingSkill,
    finalToHit: input.pilotingSkill + totalMod,
    modifiers,
    allowed: true,
  };
}

export function calculateKickToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canKick(input);
  if (!restriction.allowed) {
    return {
      baseToHit: input.pilotingSkill - KICK_TO_HIT_BONUS,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }

  const automaticSuccess = gunEmplacementAutomaticSuccess(input);
  if (automaticSuccess) {
    return {
      ...automaticSuccess,
      baseToHit: input.pilotingSkill - KICK_TO_HIT_BONUS,
    };
  }

  const modifiers: IPhysicalModifier[] = [];

  // TWRulesUnits.java:48, KickAttackAction.java:317-322.
  if (input.muleKick) {
    modifiers.push({ name: 'Mule kick', value: 1, source: 'other' });
  }

  // KickAttackAction.java:309-313.
  if (stompsInfantry(input)) {
    modifiers.push({ name: 'Stomping infantry', value: 3, source: 'other' });
  }

  if (kickActuatorDestroyed(input, ActuatorType.UPPER_LEG)) {
    modifiers.push({
      name: 'Upper leg actuator destroyed',
      value: UPPER_LEG_KICK_MODIFIER,
      source: 'actuator',
    });
  }

  if (kickActuatorDestroyed(input, ActuatorType.LOWER_LEG)) {
    modifiers.push({
      name: 'Lower leg actuator destroyed',
      value: LOWER_LEG_KICK_MODIFIER,
      source: 'actuator',
    });
  }

  if (kickActuatorDestroyed(input, ActuatorType.FOOT)) {
    modifiers.push({
      name: 'Foot actuator destroyed',
      value: FOOT_KICK_MODIFIER,
      source: 'actuator',
    });
  }

  appendCommonModifiers(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);

  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
  const baseToHit = input.pilotingSkill - KICK_TO_HIT_BONUS;

  return {
    baseToHit,
    finalToHit: baseToHit + totalMod,
    modifiers,
    allowed: true,
  };
}

export function calculateChargeToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  // Per task 3.7: charge requires the attacker ran this turn.
  const restriction = canCharge(input);
  if (!restriction.allowed) {
    return {
      baseToHit: input.pilotingSkill,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }

  const modifiers: IPhysicalModifier[] = [];

  appendCommonModifiers(modifiers, input);
  appendPilotingDifferentialModifier(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);

  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);

  return {
    baseToHit: input.pilotingSkill,
    finalToHit: input.pilotingSkill + totalMod,
    modifiers,
    allowed: true,
  };
}

export function calculateDFAToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  // Per task 3.6: DFA requires the attacker jumped this turn.
  const restriction = canDFA(input);
  if (!restriction.allowed) {
    return {
      baseToHit: input.pilotingSkill,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }

  const automaticSuccess = gunEmplacementAutomaticSuccess(input);
  if (automaticSuccess) return automaticSuccess;

  const modifiers: IPhysicalModifier[] = [];

  appendDfaTargetClassModifier(modifiers, input.targetUnitType);
  appendCommonModifiers(modifiers, input);
  appendPilotingDifferentialModifier(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);

  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);

  return {
    baseToHit: input.pilotingSkill,
    finalToHit: input.pilotingSkill + totalMod,
    modifiers,
    allowed: true,
  };
}

export function calculatePushToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canPush(input);
  if (!restriction.allowed) {
    return {
      baseToHit: input.pilotingSkill - PUSH_TO_HIT_BONUS,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }

  const baseToHit = input.pilotingSkill - PUSH_TO_HIT_BONUS;
  const modifiers: IPhysicalModifier[] = [];

  // PushAttackAction.java:313-318.
  for (const arm of ['left', 'right'] as const) {
    if (armActuatorDown(input, arm, ActuatorType.SHOULDER)) {
      modifiers.push({
        name: `${arm === 'left' ? 'Left' : 'Right'} shoulder destroyed`,
        value: SHOULDER_PUSH_MODIFIER,
        source: 'actuator',
      });
    }
  }
  appendCommonModifiers(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);
  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);

  return {
    baseToHit,
    finalToHit: baseToHit + totalMod,
    modifiers,
    allowed: true,
  };
}

export function calculateTripToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const baseToHit = input.pilotingSkill + getTripAttackBaseToHitAdjustment();
  const restriction = canTripPhysical(input);
  if (!restriction.allowed) {
    return {
      baseToHit,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }

  const modifiers: IPhysicalModifier[] = [];
  const actuators = input.componentDamage.actuators;

  if (actuators[ActuatorType.UPPER_LEG]) {
    modifiers.push({
      name: 'Upper leg actuator destroyed',
      value: UPPER_LEG_KICK_MODIFIER,
      source: 'actuator',
    });
  }

  if (actuators[ActuatorType.LOWER_LEG]) {
    modifiers.push({
      name: 'Lower leg actuator destroyed',
      value: LOWER_LEG_KICK_MODIFIER,
      source: 'actuator',
    });
  }

  if (actuators[ActuatorType.FOOT]) {
    modifiers.push({
      name: 'Foot actuator destroyed',
      value: FOOT_KICK_MODIFIER,
      source: 'actuator',
    });
  }

  if (input.legAesFunctional) {
    modifiers.push({
      name: 'Leg AES modifier',
      value: -1,
      source: 'actuator',
    });
  }

  appendCommonModifiers(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);

  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);

  return {
    baseToHit,
    finalToHit: baseToHit + totalMod,
    modifiers,
    allowed: true,
  };
}
