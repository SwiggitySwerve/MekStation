import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { getBreakGrappleAttackToHitModifiers } from './breakGrappleEligibility';
import { getBrushOffAttackToHitModifiers } from './brushOffEligibility';
import {
  FLAIL_TO_HIT_MODIFIER,
  HATCHET_TO_HIT_MODIFIER,
  LANCE_TO_HIT_MODIFIER,
  MACE_TO_HIT_MODIFIER,
  RETRACTABLE_BLADE_TO_HIT_MODIFIER,
  SWORD_TO_HIT_MODIFIER,
  TOOL_TO_HIT_MODIFIERS,
  WRECKING_BALL_TO_HIT_MODIFIER,
} from './constants';
import { getGrappleAttackToHitModifiers } from './grappleEligibility';
import {
  armActuatorDown,
  selectedArmActuatorDown,
} from './restrictionLimbValidationHelpers';
import {
  canBrushOffPhysical,
  canBreakGrapplePhysical,
  canGrapplePhysical,
  canMeleeWeapon,
} from './restrictions';
import {
  AUTOMATIC_SUCCESS_TO_HIT,
  appendCommonModifiers,
  appendDarknessPhysicalModifiers,
  appendFrogmanPhysicalModifier,
  appendMeleeArmActuatorModifiers,
  appendPilotAdvantageModifiers,
  appendZweihanderOffArmActuatorModifiers,
  attackerHasActiveTsm,
  attackerIsMekForGrapple,
  breakGrappleModifierSource,
  brushOffModifierSource,
  grappleModifierSource,
  grappleUnitKind,
  gunEmplacementAutomaticSuccess,
  selectedBrushOffArmHasClaw,
  selectedGrappleSide,
} from './toHitValidationCommon';
import {
  physicalAttackTypeLabel,
  type IPhysicalAttackInput,
  type IPhysicalModifier,
  type IPhysicalToHitResult,
} from './types';

export function calculateBrushOffToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canBrushOffPhysical(input);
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

  const brushOffModifiers = getBrushOffAttackToHitModifiers({
    upperArmWorking: !selectedArmActuatorDown(input, ActuatorType.UPPER_ARM),
    lowerArmWorking:
      input.lowerArmActuatorPresent === false
        ? false
        : !selectedArmActuatorDown(input, ActuatorType.LOWER_ARM),
    armAesFunctional: input.armAesFunctional,
    hasClaws: selectedBrushOffArmHasClaw(input),
    handActuatorPresent: input.handActuatorPresent,
    handWorking: !selectedArmActuatorDown(input, ActuatorType.HAND),
    torsoMountedCockpit: input.torsoMountedCockpit,
    headSensorHits: input.headSensorHits,
    centerTorsoSensorHits: input.centerTorsoSensorHits,
    defenderHasMagneticClaws: input.defenderHasMagneticClaws,
  });

  const modifiers: IPhysicalModifier[] = brushOffModifiers.modifiers.map(
    (modifier) => ({
      name: modifier.description,
      value: modifier.value,
      source: brushOffModifierSource(modifier.reasonCode),
    }),
  );

  if (!brushOffModifiers.possible) {
    return {
      baseToHit: input.pilotingSkill,
      finalToHit: Infinity,
      modifiers,
      allowed: false,
      restrictionReason: brushOffModifiers.impossibleReason,
      restrictionReasonCode: 'InvalidPhysicalTarget',
    };
  }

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

export function calculateGrappleToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canGrapplePhysical(input);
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

  return grappleToHitNumber(input);
}

/**
 * The number a grapple needs, legal or not: a chain whip's grapple asks no
 * legality (GrappleAttackAction.java:93-200). Each arm's actuators count for
 * that arm alone.
 */
export function grappleToHitNumber(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const works = (arm: 'left' | 'right', actuator: ActuatorType): boolean =>
    !selectedArmActuatorDown(
      { ...input, arm, limb: arm === 'left' ? 'leftArm' : 'rightArm' },
      actuator,
    );
  const grappleModifiers = getGrappleAttackToHitModifiers({
    grappleSide: selectedGrappleSide(input),
    attackerIsMek: attackerIsMekForGrapple(input),
    leftUpperArmWorking: works('left', ActuatorType.UPPER_ARM),
    leftLowerArmWorking: works('left', ActuatorType.LOWER_ARM),
    leftHandWorking: works('left', ActuatorType.HAND),
    rightUpperArmWorking: works('right', ActuatorType.UPPER_ARM),
    rightLowerArmWorking: works('right', ActuatorType.LOWER_ARM),
    rightHandWorking: works('right', ActuatorType.HAND),
    leftArmAesFunctional: input.leftArmAesFunctional,
    rightArmAesFunctional: input.rightArmAesFunctional,
    attackerHasActiveTsm: attackerHasActiveTsm(input),
    attackerUnitKind: grappleUnitKind(input.attackerUnitType),
    targetUnitKind: grappleUnitKind(input.targetUnitType),
    attackerWeightClass: input.attackerWeightClass,
    targetWeightClass: input.targetWeightClass,
  });

  const modifiers: IPhysicalModifier[] = grappleModifiers.modifiers.map(
    (modifier) => ({
      name: modifier.description,
      value: modifier.value,
      source: grappleModifierSource(modifier.reasonCode),
    }),
  );

  appendCommonModifiers(modifiers, input);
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

export function calculateBreakGrappleToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canBreakGrapplePhysical(input);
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

  const breakGrappleModifiers = getBreakGrappleAttackToHitModifiers({
    originalGrappleAttacker: input.attackerIsGrappleAttacker,
    attackerIsMek: attackerIsMekForGrapple(input),
    leftShoulderWorking: !armActuatorDown(input, 'left', ActuatorType.SHOULDER),
    leftUpperArmWorking: !armActuatorDown(
      input,
      'left',
      ActuatorType.UPPER_ARM,
    ),
    leftLowerArmWorking: !armActuatorDown(
      input,
      'left',
      ActuatorType.LOWER_ARM,
    ),
    leftHandWorking: !armActuatorDown(input, 'left', ActuatorType.HAND),
    rightShoulderWorking: !armActuatorDown(
      input,
      'right',
      ActuatorType.SHOULDER,
    ),
    rightUpperArmWorking: !armActuatorDown(
      input,
      'right',
      ActuatorType.UPPER_ARM,
    ),
    rightLowerArmWorking: !armActuatorDown(
      input,
      'right',
      ActuatorType.LOWER_ARM,
    ),
    rightHandWorking: !armActuatorDown(input, 'right', ActuatorType.HAND),
    bothArmAesFunctional:
      input.leftArmAesFunctional === true &&
      input.rightArmAesFunctional === true,
    attackerUnitKind: grappleUnitKind(input.attackerUnitType),
    targetUnitKind: grappleUnitKind(input.targetUnitType),
    attackerWeightClass: input.attackerWeightClass,
    targetWeightClass: input.targetWeightClass,
  });

  if (breakGrappleModifiers.automaticSuccess) {
    return {
      baseToHit: input.pilotingSkill,
      finalToHit: AUTOMATIC_SUCCESS_TO_HIT,
      modifiers: [],
      allowed: true,
      automaticHit: true,
      automaticHitReason: breakGrappleModifiers.automaticSuccessReason,
    };
  }

  const modifiers: IPhysicalModifier[] = breakGrappleModifiers.modifiers.map(
    (modifier) => ({
      name: modifier.description,
      value: modifier.value,
      source: breakGrappleModifierSource(modifier.reasonCode),
    }),
  );

  appendCommonModifiers(modifiers, input);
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

export function calculateMeleeWeaponToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canMeleeWeapon(input);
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

  let weaponMod = 0;
  switch (input.attackType) {
    case 'hatchet':
      weaponMod = HATCHET_TO_HIT_MODIFIER;
      break;
    case 'sword':
      weaponMod = SWORD_TO_HIT_MODIFIER;
      break;
    case 'mace':
      weaponMod = MACE_TO_HIT_MODIFIER;
      break;
    case 'lance':
      weaponMod = LANCE_TO_HIT_MODIFIER;
      break;
    case 'retractable-blade':
      weaponMod = RETRACTABLE_BLADE_TO_HIT_MODIFIER;
      break;
    case 'flail':
      weaponMod = FLAIL_TO_HIT_MODIFIER;
      break;
    case 'wrecking-ball':
      weaponMod = WRECKING_BALL_TO_HIT_MODIFIER;
      break;
    case 'backhoe':
    case 'chainsaw':
    case 'dual-saw':
    case 'combine':
    case 'mining-drill':
    case 'pile-driver':
    case 'rock-cutter':
    case 'spot-welder':
    case 'chain-whip':
    case 'vibroblade':
      weaponMod = TOOL_TO_HIT_MODIFIERS[input.attackType];
      break;
  }

  const automaticSuccess = gunEmplacementAutomaticSuccess(input);
  if (automaticSuccess) return automaticSuccess;

  const modifiers: IPhysicalModifier[] = [
    {
      name: `${physicalAttackTypeLabel(input.attackType)} modifier`,
      value: weaponMod,
      source: 'weapon',
    },
  ];

  appendCommonModifiers(modifiers, input);
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  appendFrogmanPhysicalModifier(modifiers, input);
  appendMeleeArmActuatorModifiers(modifiers, input);
  appendZweihanderOffArmActuatorModifiers(modifiers, input);
  const totalMod = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);

  return {
    baseToHit: input.pilotingSkill,
    finalToHit: input.pilotingSkill + totalMod,
    modifiers,
    allowed: true,
  };
}
